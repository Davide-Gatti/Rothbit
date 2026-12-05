package com.rothbit.strictnumericinput

import android.text.Editable
import android.text.InputFilter
import android.text.Spanned
import android.text.TextWatcher
import android.widget.EditText
import com.facebook.react.bridge.ReactContext
import com.facebook.react.uimanager.UIManagerHelper
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.WeakHashMap

private const val MAX_LIQUIDITY_DIGITS = 8

class StrictNumericInputModule : Module() {
  private val formattingWatchers = WeakHashMap<EditText, ThousandsFormattingWatcher>()

  override fun definition() = ModuleDefinition {
    Name("StrictNumericInput")

    AsyncFunction("installAsync") { reactTag: Int ->
      val reactContext = appContext.reactContext as? ReactContext
        ?: return@AsyncFunction false
      val editText = UIManagerHelper
        .getUIManagerForReactTag(reactContext, reactTag)
        ?.resolveView(reactTag) as? EditText
        ?: return@AsyncFunction false

      editText.filters = (
        editText.filters.filterNot { it is ThousandsInputFilter } + ThousandsInputFilter()
      ).toTypedArray()
      if (!formattingWatchers.containsKey(editText)) {
        val watcher = ThousandsFormattingWatcher(editText)
        editText.addTextChangedListener(watcher)
        formattingWatchers[editText] = watcher
      }

      true
    }.runOnQueue(Queues.MAIN)
  }
}

private class ThousandsFormattingWatcher(
  private val editText: EditText
) : TextWatcher {
  private var isFormatting = false

  override fun beforeTextChanged(
    text: CharSequence?,
    start: Int,
    count: Int,
    after: Int
  ) = Unit

  override fun onTextChanged(
    text: CharSequence?,
    start: Int,
    before: Int,
    count: Int
  ) = Unit

  override fun afterTextChanged(editable: Editable) {
    if (isFormatting) {
      return
    }

    val current = editable.toString()
    val digits = current.filter(Char::isDigit)
    val formatted = digits.reversed()
      .chunked(3)
      .joinToString(".")
      .reversed()

    if (current == formatted) {
      return
    }

    val oldCursor = editText.selectionStart.coerceAtLeast(0)
    val digitsBeforeCursor = current
      .take(oldCursor.coerceAtMost(current.length))
      .count(Char::isDigit)
    val newCursor = cursorAfterDigit(formatted, digitsBeforeCursor)

    isFormatting = true
    editable.replace(0, editable.length, formatted)
    editText.setSelection(newCursor.coerceAtMost(editable.length))
    isFormatting = false
  }

  private fun cursorAfterDigit(value: String, digitCount: Int): Int {
    if (digitCount == 0) {
      return 0
    }

    var digitsSeen = 0
    value.forEachIndexed { index, character ->
      if (character.isDigit()) {
        digitsSeen += 1
        if (digitsSeen == digitCount) {
          return index + 1
        }
      }
    }

    return value.length
  }
}

private class ThousandsInputFilter : InputFilter {
  override fun filter(
    source: CharSequence,
    start: Int,
    end: Int,
    dest: Spanned,
    dstart: Int,
    dend: Int
  ): CharSequence? {
    if (start == end) {
      return null
    }

    val original = source.subSequence(start, end).toString()
    val digitsOutsideSelection = dest
      .removeRange(dstart, dend)
      .count(Char::isDigit)
    var availableDigits = (MAX_LIQUIDITY_DIGITS - digitsOutsideSelection)
      .coerceAtLeast(0)
    val filtered = buildString {
      original.forEach { character ->
        when {
          character.isDigit() && availableDigits > 0 -> {
            append(character)
            availableDigits -= 1
          }
          character == '.' -> append(character)
        }
      }
    }
    val candidate = dest.replaceRange(dstart, dend, filtered)
    val isGeneratedThousandsFormat = candidate.matches(
      Regex("^(?:[0-9]+|[0-9]{1,3}(?:\\.[0-9]{3})+)$")
    )

    return when {
      filtered == original && !original.contains('.') -> null
      filtered == original && isGeneratedThousandsFormat -> null
      isGeneratedThousandsFormat -> filtered
      else -> filtered.filter(Char::isDigit)
    }
  }
}
