package com.rokid.bounty

data class PairingPayload(
    val serverUrl: String,
    val pairingToken: String,
)

data class HudTask(
    val id: String,
    val environmentPhrase: String,
    val checklistItems: List<String>,
    val steps: List<String>,
)

data class EvalVerdict(
    val passed: Boolean,
    val payout: Double,
)

data class PollSnapshot(
    val paired: Boolean,
    val debugEnabled: Boolean,
    val activeTask: HudTask?,
)
