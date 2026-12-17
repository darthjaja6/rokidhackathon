package com.rokid.bounty

import android.content.Context
import android.graphics.Typeface

object HudFonts {
    @Volatile
    private var displayBoldCached: Typeface? = null

    @Volatile
    private var monoBoldCached: Typeface? = null

    fun displayBold(context: Context): Typeface {
        displayBoldCached?.let { return it }
        synchronized(this) {
            displayBoldCached?.let { return it }
            val tf = Typeface.createFromAsset(context.assets, "fonts/ChakraPetch-Bold.ttf")
            displayBoldCached = tf
            return tf
        }
    }

    fun monoBold(context: Context): Typeface {
        monoBoldCached?.let { return it }
        synchronized(this) {
            monoBoldCached?.let { return it }
            val base = Typeface.createFromAsset(context.assets, "fonts/JetBrainsMono.ttf")
            val tf = Typeface.create(base, Typeface.BOLD)
            monoBoldCached = tf
            return tf
        }
    }
}
