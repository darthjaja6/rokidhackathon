package com.rokid.bounty

sealed interface TaskCode {
    data object Demo : TaskCode
}

data class PairingPayload(
    val serverUrl: String,
    val pairingToken: String,
) : TaskCode

data class Tier(val name: String, val required: Int, val bonus: Int)

data class Receipt(
    val baseCents: Int,
    val bonusCents: Int,
    val completed: Int,
    val tierIndex: Int,
    val tiers: List<Tier>,
)

data class HudTask(
    val id: String,
    val title: String,
    val environment: String,
    val props: List<String>,
    val steps: List<String>,
    val offline: Boolean = false,
) {
    val illustrated get() = id == orange.id && title == orange.title && steps == orange.steps

    companion object {
        // The hosted board uses its catalog ID for offline previews.
        val orange = HudTask(
            "apple-slice", "Slice an Orange", "Kitchen",
            listOf("Cutting board", "Knife", "Orange", "Plate"),
            listOf(
                "Place the orange on the cutting board.",
                "Cut the orange into wedges.",
                "Arrange the orange wedges on the plate.",
            ),
            offline = true,
        )
    }
}

data class PollSnapshot(
    val paired: Boolean,
    val activeTask: HudTask?,
)
