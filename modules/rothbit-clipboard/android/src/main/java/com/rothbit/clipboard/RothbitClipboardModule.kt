package com.rothbit.clipboard

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class RothbitClipboardModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("RothbitClipboard")

    AsyncFunction("setStringAsync") { value: String ->
      val context = appContext.reactContext
        ?: return@AsyncFunction false
      val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE)
        as? ClipboardManager
        ?: return@AsyncFunction false

      clipboard.setPrimaryClip(ClipData.newPlainText("Codice di invito", value))
      true
    }.runOnQueue(Queues.MAIN)
  }
}
