package com.rothbit.custody

import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition


// Solo geometria dell'interfaccia; nessun accesso alla custodia del wallet.
class RothbitSystemBarsModule : Module() {

    private fun navigationInsets(current: WindowInsetsCompat? = null): Map<String, Double> {

        val view = appContext.currentActivity?.window?.decorView
        val insets = (current ?: view?.let { ViewCompat.getRootWindowInsets(it) })
            ?.getInsets(WindowInsetsCompat.Type.navigationBars())
        val density = view?.resources?.displayMetrics?.density?.toDouble() ?: 1.0
        return mapOf("left" to (insets?.left ?: 0) / density,
            "right" to (insets?.right ?: 0) / density, "bottom" to (insets?.bottom ?: 0) / density)
    }


    override fun definition() = ModuleDefinition {

        Name("RothbitSystemBars")
        Events("navigationInsetsChanged")
        AsyncFunction("getNavigationInsets") { navigationInsets() }.runOnQueue(Queues.MAIN)
        OnStartObserving {
            val activity = appContext.currentActivity
            activity?.runOnUiThread {
                val content = activity.findViewById<android.view.View>(android.R.id.content)
                ViewCompat.setOnApplyWindowInsetsListener(content) { _, insets ->
                    sendEvent("navigationInsetsChanged", navigationInsets(insets))
                    insets
                }
                ViewCompat.requestApplyInsets(content)
            }
        }
        OnStopObserving {
            val activity = appContext.currentActivity
            activity?.runOnUiThread {
                ViewCompat.setOnApplyWindowInsetsListener(activity.findViewById(android.R.id.content), null)
            }
        }
    }
}
