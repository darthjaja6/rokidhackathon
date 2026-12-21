from typing import Literal
import math
from pydantic import BaseModel, ConfigDict, Field, model_validator


Role = Literal["object", "source", "destination", "instrument", "direction", "substance", "state"]
OBJECT_ROLES = {"object", "source", "destination", "instrument"}


class Record(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Evidence(Record):
    id: str
    source_frame: int = Field(ge=0)
    timestamp_s: float = Field(ge=0)
    image_path: str
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")


class Claim(Record):
    text: str = Field(min_length=1)
    epistemic: Literal["observed", "inferred"]
    evidence_ids: list[str] = Field(min_length=1)


class ObservedClaim(Claim):
    epistemic: Literal["observed"]


class ObjectRecord(Record):
    id: str
    label: str
    evidence_ids: list[str] = Field(min_length=1)


class Binding(Record):
    role: Role
    value: str = Field(min_length=1, description="For object/source/destination/instrument: an id listed in objects, including support surfaces. For direction/substance/state: grounded text.")


class Property(Record):
    kind: Literal["affordance", "contact_region", "constraint", "relation"]
    object_ids: list[str] = Field(min_length=1)
    claim: Claim


class Segment(Record):
    id: str
    start_s: float = Field(ge=0)
    end_s: float = Field(gt=0)
    skill_id: str
    task: str
    object_ids: list[str] = Field(min_length=1)
    claims: list[Claim] = Field(min_length=1)
    bindings: list[Binding] = Field(default_factory=list)
    properties: list[Property] = Field(default_factory=list)

    @model_validator(mode="after")
    def ordered(self):
        if self.end_s <= self.start_s:
            raise ValueError("Segment must have positive duration")
        return self


class Experience(Record):
    id: str
    segment_id: str
    object_ids: list[str] = Field(min_length=1)
    pre_state: Claim
    action: Claim
    post_state: Claim
    physical_inferences: list[Claim] = Field(default_factory=list)
    verification: Literal["video_observed_only"] = "video_observed_only"


class Annotation(Record):
    episode_id: str
    method: Literal["frame_review", "vlm"]
    annotator: str
    reviewed: bool
    objects: list[ObjectRecord] = Field(min_length=1)
    segments: list[Segment] = Field(min_length=1)
    experiences: list[Experience] = Field(min_length=1)


class Asset(Record):
    path: str
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    bytes: int = Field(gt=0)


class Provenance(Record):
    dataset: str
    source_url: str
    media_uri: str
    source_split: Literal["train", "test", "unspecified"]
    license: str
    license_url: str
    usage: str
    training_eligible: bool = False
    task_hint: str
    task_hint_origin: Literal["dataset_metadata", "user"]


class Episode(Record):
    schema_version: Literal["1.0"] = "1.0"
    episode_id: str
    provenance: Provenance
    raw_video: Asset
    source_metadata: list[Asset] = Field(default_factory=list)
    normalized_video: Asset
    media: dict
    quality: dict
    evidence: list[Evidence] = Field(min_length=1)
    annotation: Annotation | None = None

    @model_validator(mode="after")
    def validate_evidence(self):
        evidence = {e.id: e for e in self.evidence}
        if len(evidence) != len(self.evidence):
            raise ValueError("Duplicate evidence ids")
        duration = self.media["source_duration_s"]
        frame_count = self.media["source_frame_count"]
        pts = self.media["source_frame_pts_s"]
        if duration <= 0 or not math.isfinite(duration) or len(pts) != frame_count or frame_count < 2 or not all(math.isfinite(t) for t in pts) or any(b <= a for a, b in zip(pts, pts[1:])):
            raise ValueError("Invalid source frame PTS mapping")
        if any(e.timestamp_s >= duration for e in self.evidence):
            raise ValueError("Evidence outside video")
        for e in self.evidence:
            if e.source_frame >= frame_count or abs(e.timestamp_s - (pts[e.source_frame] - pts[0])) > 1e-6:
                raise ValueError("Evidence frame or timestamp differs from source PTS mapping")
        a = self.annotation
        if a is None:
            return self
        if a.episode_id != self.episode_id:
            raise ValueError("Annotation episode mismatch")
        objects = {o.id: o for o in a.objects}
        segments = {s.id: s for s in a.segments}
        if len(objects) != len(a.objects) or len(segments) != len(a.segments):
            raise ValueError("Duplicate object or segment ids")
        if len({x.id for x in a.experiences}) != len(a.experiences):
            raise ValueError("Duplicate experience ids")
        for o in a.objects:
            if not set(o.evidence_ids) <= evidence.keys():
                raise ValueError("Unknown object evidence")
        def check_claim(claim, segment):
            for eid in claim.evidence_ids:
                if eid not in evidence or not segment.start_s <= evidence[eid].timestamp_s <= segment.end_s:
                    raise ValueError(f"Claim evidence {eid} outside segment")
        for s in a.segments:
            if s.end_s > duration or not set(s.object_ids) <= objects.keys():
                raise ValueError("Segment outside duration or unknown objects")
            pairs = [(b.role, b.value) for b in s.bindings]
            if len(pairs) != len(set(pairs)):
                raise ValueError("Duplicate segment argument bindings")
            if any(b.role in OBJECT_ROLES and b.value not in s.object_ids for b in s.bindings):
                raise ValueError("Segment binding references unknown object")
            for p in s.properties:
                if not set(p.object_ids) <= set(s.object_ids):
                    raise ValueError("Segment property references unknown object")
            for c in [*s.claims, *[p.claim for p in s.properties]]:
                check_claim(c, s)
        for x in a.experiences:
            if x.segment_id not in segments or not set(x.object_ids) <= set(segments[x.segment_id].object_ids):
                raise ValueError("Unknown segment or experience objects")
            for c in [x.pre_state, x.action, x.post_state, *x.physical_inferences]:
                check_claim(c, segments[x.segment_id])
            if any(c.epistemic != "observed" for c in [x.pre_state, x.action, x.post_state]):
                raise ValueError("Core state transition must be observed")
            if any(c.epistemic != "inferred" for c in x.physical_inferences):
                raise ValueError("Physical inferences must be labeled inferred")
            pre = max(evidence[eid].timestamp_s for eid in x.pre_state.evidence_ids)
            post = min(evidence[eid].timestamp_s for eid in x.post_state.evidence_ids)
            if pre >= post or any(not pre <= evidence[eid].timestamp_s <= post for eid in x.action.evidence_ids):
                raise ValueError("State transition evidence is not temporally ordered")
        return self
