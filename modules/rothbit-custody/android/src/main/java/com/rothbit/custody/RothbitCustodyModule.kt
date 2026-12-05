package com.rothbit.custody

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyInfo
import android.security.keystore.KeyProperties
import android.security.keystore.StrongBoxUnavailableException
import android.util.Base64
import android.view.WindowManager
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec


// La chiave WDK è avvolta da una chiave non esportabile; seed e firma restano WDK.
class RothbitCustodyModule : Module() {

    @Volatile private var selectedWallet = "[\"default\"]"
    private val handler = Handler(Looper.getMainLooper())
    @Volatile private var unlocked = false
    @Volatile private var backgroundAt: Long? = null
    @Volatile private var authenticating = false
    @Volatile private var requiresCredential = false
    private var pending: Promise? = null
    private var cancellation: CancellationSignal? = null
    private val expire = Runnable { unlocked = false }
    private val context get() = requireNotNull(appContext.reactContext)
    private val preferences get() = context.getSharedPreferences("rothbit.custody.v2", Context.MODE_PRIVATE)
    private val keystore get() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    private val deviceSecure get() = (context.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager).isDeviceSecure


    override fun definition() = ModuleDefinition {

        Name("RothbitCustody")
        Function("remainingGrace") {
            val since = backgroundAt
            if (since == null) 30000.0 else maxOf(0L, 30000 - (SystemClock.elapsedRealtime() - since)).toDouble()
        }
        Function("elapsedRealtime") { SystemClock.elapsedRealtime().toDouble() }
        Function("isAuthenticating") { authenticating }
        Function("sessionValid") { valid() }
        Function("lock") { invalidate() }
        Function("selectWallet") { id: String ->
            if (selectedWallet != id) invalidate()
            selectedWallet = id
        }
        Function("protection") { protection() }
        Function("listRecordIds") { preferences.all.keys.map { it.removePrefix("commit:") }.distinct() }
        Function("hasRecord") { id: String -> preferences.contains(id) || preferences.contains("commit:" + id) }
        Function("recordState") { id: String -> walletState(id) }
        AsyncFunction("authorize") { promise: Promise -> authorize(promise) }.runOnQueue(expo.modules.kotlin.functions.Queues.MAIN)
        AsyncFunction("stage") { id: String, seed: String, entropy: String, key: String ->

            check(valid()) { "Wallet locked" }
            check(id == selectedWallet) { "Wallet selection requires unlock" }
            check(walletState(id) != "active") { "Wallet already committed" }
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, wrappingKey(id))
            cipher.updateAAD(binding(id, seed, entropy))
            val bytes = key.toByteArray(Charsets.UTF_8)
            val wrapped = try { cipher.doFinal(bytes) } finally { bytes.fill(0) }
            val data = JSONObject().put("state", "staged").put("seed", seed).put("entropy", entropy)
                .put("iv", encode(cipher.iv)).put("key", encode(wrapped))
            check(preferences.edit().putString(id, data.toString()).commit()) { "Storage write failed" }
        }
        AsyncFunction("read") { id: String ->

            check(valid()) { "Wallet locked" }
            check(id == selectedWallet) { "Wallet selection requires unlock" }
            walletState(id)
            val data = record(id) ?: return@AsyncFunction null
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, wrappingKey(id), GCMParameterSpec(128, decode(data.getString("iv"))))
            cipher.updateAAD(binding(id, data.getString("seed"), data.getString("entropy")))
            val bytes = cipher.doFinal(decode(data.getString("key")))
            try {
                mapOf("encryptedSeed" to data.getString("seed"), "encryptedEntropy" to data.getString("entropy"),
                    "encryptionKey" to String(bytes, Charsets.UTF_8))
            } finally { bytes.fill(0) }
        }
        AsyncFunction("activate") { id: String ->

            check(valid()) { "Wallet locked" }
            check(id == selectedWallet) { "Wallet selection requires unlock" }
            val data = requireNotNull(record(id))
            data.put("state", "active")
            check(preferences.edit().putString(id, data.toString()).putBoolean("commit:" + id, true).commit()) { "Storage activation failed" }
        }
        AsyncFunction("deleteRecord") { id: String ->
            check(valid()) { "Wallet locked" }
            check(id == selectedWallet) { "Wallet selection requires unlock" }
            check(preferences.edit().remove(id).remove("commit:" + id).commit()) { "Storage deletion failed" }
        }
        OnActivityEntersBackground {
            // FLAG_SECURE vale anche per la task snapshot. Rimane attivo nell'intera app.
            if (!authenticating) {
                backgroundAt = SystemClock.elapsedRealtime()
                handler.removeCallbacks(expire)
                handler.postDelayed(expire, 30000)
            }
        }
        OnActivityEntersForeground {
            secureWindow()
            if (!valid()) unlocked = false
            backgroundAt = null
            handler.removeCallbacks(expire)
        }
        OnActivityResult { _, result ->
            if (result.requestCode == 48217 && pending != null) {
                finishAuthentication(result.resultCode == Activity.RESULT_OK)
            }
        }
        OnCreate { secureWindow() }
        OnDestroy { invalidate() }
    }


    private fun secureWindow() {

        val activity = appContext.currentActivity ?: return
        // Expo può riprodurre gli eventi di lifecycle sul thread JS durante l'avvio.
        activity.runOnUiThread { activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE) }
    }


    private fun valid(): Boolean {

        if (requiresCredential && !deviceSecure) unlocked = false
        val since = backgroundAt
        if (since != null && SystemClock.elapsedRealtime() - since >= 30000) unlocked = false
        return unlocked
    }


    private fun invalidate() {

        unlocked = false
        cancellation?.cancel()
        cancellation = null
        handler.removeCallbacks(expire)
    }


    private fun wrappingKey(id: String = selectedWallet): SecretKey {

        val digest = MessageDigest.getInstance("SHA-256").digest(id.toByteArray(Charsets.UTF_8))
        val alias = "rothbit.custody.v2." + digest.joinToString("") { "%02x".format(it) }
        val store = keystore
        if (store.containsAlias(alias)) return store.getKey(alias, null) as SecretKey
        // Un record senza chiave indica invalidazione/corruzione, mai un downgrade.
        check(!preferences.contains(id) && !preferences.contains("commit:" + id)) { "Keystore key missing: recover from seed" }
        fun generate(strongBox: Boolean): SecretKey {
            val specification = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setIsStrongBoxBacked(strongBox)
                .setUserAuthenticationRequired(deviceSecure)
            if (deviceSecure) {
                if (Build.VERSION.SDK_INT >= 30) specification.setUserAuthenticationParameters(30,
                    KeyProperties.AUTH_BIOMETRIC_STRONG or KeyProperties.AUTH_DEVICE_CREDENTIAL)
                else specification.setUserAuthenticationValidityDurationSeconds(30)
            }
            return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
                init(specification.build()); generateKey()
            }
        }
        return try { generate(context.packageManager.hasSystemFeature("android.hardware.strongbox_keystore")) } catch (_: StrongBoxUnavailableException) { generate(false) }
    }


    private fun protection(): Map<String, Any> {

        val key = wrappingKey()
        val info = SecretKeyFactory.getInstance(key.algorithm, "AndroidKeyStore").getKeySpec(key, KeyInfo::class.java) as KeyInfo
        requiresCredential = info.isUserAuthenticationRequired
        check(!info.isUserAuthenticationRequired || deviceSecure) { "Device credential removed: recover from seed" }
        val hardware = if (Build.VERSION.SDK_INT >= 31) when (info.securityLevel) {
            KeyProperties.SECURITY_LEVEL_STRONGBOX -> "strongbox"
            KeyProperties.SECURITY_LEVEL_TRUSTED_ENVIRONMENT -> "tee"
            else -> "software"
        } else if (info.isInsideSecureHardware) "tee" else "software"
        return mapOf("hardware" to hardware, "authenticated" to info.isUserAuthenticationRequired,
            "authenticationHardwareEnforced" to info.isUserAuthenticationRequirementEnforcedBySecureHardware,
            "deviceSecure" to deviceSecure, "reduced" to (!info.isUserAuthenticationRequired || hardware == "software" || !info.isUserAuthenticationRequirementEnforcedBySecureHardware))
    }


    private fun authorize(promise: Promise) {

        check(pending == null) { "Authentication already running" }
        protection() // Verifica la chiave prima del prompt; gli errori non diventano modalità ridotta.
        pending = promise
        authenticating = true
        if (!deviceSecure) { finishAuthentication(true); return }
        val activity = requireNotNull(appContext.currentActivity)
        if (Build.VERSION.SDK_INT < 30) {
            val keyguard = context.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
            activity.startActivityForResult(keyguard.createConfirmDeviceCredentialIntent("Sblocca Rothbit", "Conferma il PIN del dispositivo"), 48217)
            return
        }
        cancellation = CancellationSignal()
        BiometricPrompt.Builder(activity).setTitle("Sblocca Rothbit")
            .setAllowedAuthenticators(android.hardware.biometrics.BiometricManager.Authenticators.BIOMETRIC_STRONG or
                android.hardware.biometrics.BiometricManager.Authenticators.DEVICE_CREDENTIAL)
            .build().authenticate(requireNotNull(cancellation), activity.mainExecutor, object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) { finishAuthentication(true) }
                override fun onAuthenticationError(errorCode: Int, errString: CharSequence) { finishAuthentication(false) }
            })
    }


    private fun finishAuthentication(success: Boolean) {

        val promise = pending ?: return
        pending = null
        authenticating = false
        cancellation = null
        unlocked = success
        backgroundAt = null
        if (success) promise.resolve(true) else promise.reject("AUTH_CANCELLED", "Autenticazione annullata o non riuscita", null)
    }


    private fun walletState(id: String): String? {

        val data = record(id)
        val committed = preferences.getBoolean("commit:" + id, false)
        check(!committed || data != null) { "Committed wallet missing: recover from seed" }
        val state = data?.getString("state")
        check(state == null || state == "active" || state == "staged") { "Corrupt wallet state: recover from seed" }
        check(!committed || state == "active") { "Committed wallet state changed: recover from seed" }
        return state
    }


    private fun binding(id: String, seed: String, entropy: String) =
        (id + "\u0000" + seed + "\u0000" + entropy).toByteArray(Charsets.UTF_8)


    private fun record(id: String): JSONObject? = preferences.getString(id, null)?.let { JSONObject(it) }
    private fun encode(bytes: ByteArray) = Base64.encodeToString(bytes, Base64.NO_WRAP)
    private fun decode(value: String) = Base64.decode(value, Base64.NO_WRAP)
}
