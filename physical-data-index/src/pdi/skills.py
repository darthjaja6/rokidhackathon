"""Grounded events and a transactional, persistent symbolic skill library."""
from copy import deepcopy
import hashlib
import json
from typing import Literal
from pydantic import Field, model_validator
from .schema import Binding, OBJECT_ROLES, ObjectRecord, ObservedClaim, Property, Record, Role


class Event(Record):
    id: str = Field(pattern=r"^[a-zA-Z0-9_-]+$")
    transformation: str = Field(min_length=1)
    bindings: list[Binding] = Field(min_length=1)
    pre_state: ObservedClaim = Field(description="One visible state before this atomic transformation.")
    action: ObservedClaim = Field(description="One atomic hand-object action between the pre/post states.")
    post_state: ObservedClaim = Field(description="One unambiguous visible resulting state; if ambiguous, report uncertainty instead of this event.")
    properties: list[Property]

    @model_validator(mode="after")
    def bindings_and_states(self):
        pairs = [(b.role, b.value) for b in self.bindings]
        if len(set(pairs)) != len(pairs) or "object" not in {b.role for b in self.bindings}:
            raise ValueError("Event requires unique (role, value) bindings including object")
        return self


class Uncertainty(Record):
    evidence_ids: list[str] = Field(min_length=1)
    reason: str = Field(min_length=1)


class Grounding(Record):
    objects: list[ObjectRecord] = Field(description="All visible participants referenced by object/source/destination/instrument bindings, including supports and containers.")
    events: list[Event]
    uncertainties: list[Uncertainty]


class Parameter(Record):
    role: Role
    required: bool


class SkillSpec(Record):
    id: str = Field(pattern=r"^[a-z][a-z0-9_]*$")
    description: str = Field(min_length=1)
    parameters: list[Parameter] = Field(min_length=1)
    precondition: str = Field(min_length=1)
    effect: str = Field(min_length=1)

    @model_validator(mode="after")
    def parameters_valid(self):
        roles = [p.role for p in self.parameters]
        if len(set(roles)) != len(roles) or not any(p.role == "object" and p.required for p in self.parameters):
            raise ValueError("Skill requires unique parameters including required object")
        return self


class Skill(SkillSpec):
    origin: Literal["seed", "vlm"]
    supporting_events: list[str]
    reviewed: bool = False


class Library(Record):
    schema_version: Literal["1.0"] = "1.0"
    version: int = Field(ge=0)
    skills: list[Skill]

    @model_validator(mode="after")
    def unique(self):
        if len({s.id for s in self.skills}) != len(self.skills):
            raise ValueError("Duplicate skill ids")
        supports = [ref for s in self.skills for ref in s.supporting_events]
        if len(set(supports)) != len(supports):
            raise ValueError("An event cannot support multiple skills or be replayed")
        return self


class Decision(Record):
    event_id: str
    choice: Literal["REUSE", "CREATE", "UNCERTAIN"]
    skill_id: str | None = Field(description="Existing skill id for REUSE; null for CREATE and UNCERTAIN.")
    new_skill: SkillSpec | None = Field(description="New skill spec for CREATE; null for REUSE and UNCERTAIN.")
    rationale: str = Field(min_length=1)

    @property
    def target_skill_id(self) -> str | None:
        return self.new_skill.id if self.choice == "CREATE" else self.skill_id

    @model_validator(mode="after")
    def shape(self):
        if self.choice == "CREATE":
            if self.new_skill is None or self.skill_id is not None:
                raise ValueError("CREATE needs new_skill only (skill_id must be null)")
        elif self.choice == "REUSE":
            if self.skill_id is None or self.new_skill is not None:
                raise ValueError("REUSE needs existing skill_id only")
        elif self.skill_id is not None or self.new_skill is not None:
            raise ValueError("UNCERTAIN cannot mutate the library")
        return self


class Decisions(Record):
    decisions: list[Decision]


def digest(value) -> str:
    if isinstance(value, Record):
        value = value.model_dump()
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False, allow_nan=False).encode()).hexdigest()


def validate_grounding(g: Grounding, evidence: list, window: dict) -> Grounding:
    frames = {e.id: e for e in evidence}
    visible = set(window["evidence_ids"])
    objects = {o.id: o for o in g.objects}
    if len(objects) != len(g.objects) or len({e.id for e in g.events}) != len(g.events):
        raise ValueError("Duplicate grounding object/event id")
    def cited(ids):
        if not set(ids) <= visible:
            raise ValueError("Citation outside the supplied window")
    for o in g.objects:
        cited(o.evidence_ids)
    owned = []
    for e in g.events:
        for b in e.bindings:
            if b.role in OBJECT_ROLES and b.value not in objects:
                raise ValueError("Binding references unknown object")
        for c in [e.pre_state, e.action, e.post_state, *[p.claim for p in e.properties]]:
            cited(c.evidence_ids)
        for p in e.properties:
            if not set(p.object_ids) <= objects.keys():
                raise ValueError("Property references unknown objects")
        pre = max(frames[i].timestamp_s for i in e.pre_state.evidence_ids)
        post = min(frames[i].timestamp_s for i in e.post_state.evidence_ids)
        action = [frames[i].timestamp_s for i in e.action.evidence_ids]
        anchor = post  # Derived from source PTS; never separately predicted.
        if pre >= post or any(not pre <= t <= post for t in action):
            raise ValueError("Event evidence must order pre → action → post")
        start = min(frames[i].timestamp_s for i in e.pre_state.evidence_ids)
        end = max(frames[i].timestamp_s for i in e.post_state.evidence_ids)
        if any(not start <= frames[i].timestamp_s <= end for p in e.properties for i in p.claim.evidence_ids):
            raise ValueError("Property evidence must fall within its event")
        if window["owner_start_s"] <= anchor < window["owner_end_s"]:
            owned.append((anchor, e))
    for u in g.uncertainties:
        cited(u.evidence_ids)
    owned.sort(key=lambda item: item[0])
    kept_events = [e for _, e in owned]
    used_objects = ({b.value for e in kept_events for b in e.bindings if b.role in OBJECT_ROLES} |
                    {oid for e in kept_events for p in e.properties for oid in p.object_ids})
    kept_objects = [o for o in g.objects if o.id in used_objects]
    return Grounding(objects=kept_objects, events=kept_events, uncertainties=g.uncertainties)


def apply_decisions(library: Library, grounding: Grounding, decisions: Decisions, episode_id: str, window_id: str):
    if [d.event_id for d in decisions.decisions] != [e.id for e in grounding.events]:
        raise ValueError("Exactly one ordered decision per event is required")
    result = deepcopy(library)
    catalog = {s.id: s for s in result.skills}
    logs = []
    for event, decision in zip(grounding.events, decisions.decisions):
        before = digest(result)
        ref = f"{episode_id}/{window_id}/{event.id}"
        if any(ref in s.supporting_events for s in result.skills):
            raise ValueError("Event already assigned; cannot replay")
        if decision.choice != "UNCERTAIN":
            if decision.choice == "CREATE":
                if decision.new_skill.id in catalog:
                    raise ValueError("CREATE cannot overwrite a skill")
                skill = Skill(**decision.new_skill.model_dump(), origin="vlm", supporting_events=[], reviewed=False)
                result.skills.append(skill)
                catalog[skill.id] = skill
            else:
                if decision.skill_id not in catalog:
                    raise ValueError("REUSE references unknown skill")
                skill = catalog[decision.skill_id]
            roles = {b.role for b in event.bindings}
            required = {p.role for p in skill.parameters if p.required}
            if not required <= roles:
                raise ValueError(f"Event missing required roles for skill {skill.id}")
            skill.supporting_events.append(ref)
            result.version += 1
        logs.append({"event_ref": ref, **decision.model_dump(), "library_before_sha256": before,
                     "library_after_sha256": digest(result), "library_version": result.version})
    return Library.model_validate(result.model_dump()), logs
