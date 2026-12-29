package com.localediting.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.provider.OpenableColumns
import android.util.Base64
import android.util.Log
import android.view.WindowManager
import android.webkit.WebView
import androidx.activity.result.ActivityResult
import androidx.core.content.IntentCompat
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.WebViewListener
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.BufferedWriter
import java.io.Closeable
import java.io.IOException
import java.io.InputStream
import java.util.Locale
import java.util.UUID

@CapacitorPlugin(name = "LanjianNative")
class LanjianNativePlugin : Plugin() {
    companion object {
        private const val SHARE_LIMIT = 32 * 1024 * 1024
        private const val WRITE_UNITS = 32 * 1024
        private const val SHARE_BYTES = 96 * 1024
    }

    // PluginMethod 在 Capacitor 的任务线程上顺序运行。Activity 回调也切回同一线程后再访问文件。
    private class Document(val writer: BufferedWriter) {
        val id = UUID.randomUUID().toString()
    }
    private class Share(val input: InputStream) {
        val id = UUID.randomUUID().toString()
        val buffer = ByteArray(SHARE_BYTES)
        var total = 0
    }
    private var choosingDocument = false
    private var output: Document? = null
    private var share: Share? = null

    private var themeColor = Color.parseColor("#fafbfc")
    private var darkTheme = false

    private fun applyNativeTheme() {
        activity.window.decorView.setBackgroundColor(themeColor)
        bridge.webView.setBackgroundColor(themeColor)
        val controller = WindowCompat.getInsetsController(activity.window, activity.window.decorView)
        controller.isAppearanceLightStatusBars = !darkTheme
        controller.isAppearanceLightNavigationBars = !darkTheme
    }

    override fun handleOnConfigurationChanged(newConfig: Configuration) {
        super.handleOnConfigurationChanged(newConfig)
        activity.window.decorView.post { applyNativeTheme() }
    }

    override fun handleOnResume() {
        super.handleOnResume()
        activity.window.decorView.post { applyNativeTheme() }
    }

    override fun load() {
        activity.runOnUiThread { installEdgeToEdge() }
        handleShareIntent(activity.intent)
    }

    // 背景延伸到透明系统栏；安全区注入 CSS，不依赖手机 WebView 的 env() 实现。
    @Suppress("DEPRECATION")
    private fun installEdgeToEdge() {
        val window = activity.window
        val decor = window.decorView
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isStatusBarContrastEnforced = false
            window.isNavigationBarContrastEnforced = false
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val attributes = window.attributes
            attributes.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            window.attributes = attributes
        }
        ViewCompat.setOnApplyWindowInsetsListener(decor) { view, insets ->
            val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val keyboard = insets.isVisible(WindowInsetsCompat.Type.ime())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            // 键盘仍由原生收缩视口，系统栏不再产生异色留白。
            view.setPadding(0, 0, 0, if (keyboard) ime.bottom else 0)
            val density = context.resources.displayMetrics.density
            val script = String.format(Locale.US,
                "document.documentElement.style.setProperty('--safe-area-inset-top', '%fpx');" +
                "document.documentElement.style.setProperty('--safe-area-inset-right', '%fpx');" +
                "document.documentElement.style.setProperty('--safe-area-inset-bottom', '%fpx');" +
                "document.documentElement.style.setProperty('--safe-area-inset-left', '%fpx');",
                safe.top / density, safe.right / density, (if (keyboard) 0 else safe.bottom) / density, safe.left / density)
            bridge.webView.evaluateJavascript(script, null)
            WindowInsetsCompat.Builder(insets)
                .setInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(), Insets.NONE)
                .build()
        }
        bridge.addWebViewListener(object : WebViewListener() {
            private var loaded = false
            override fun onPageStarted(webView: WebView) {
                if (loaded) bridge.execute { releaseTransfers() }
            }

            override fun onPageCommitVisible(view: WebView, url: String) {
                loaded = true
                ViewCompat.requestApplyInsets(decor)
            }
        })
        ViewCompat.requestApplyInsets(decor)
        decor.post { applyNativeTheme() }
    }

    override fun handleOnNewIntent(intent: Intent) {
        super.handleOnNewIntent(intent)
        handleShareIntent(intent)
    }

    @PluginMethod
    fun clearCache(call: PluginCall) {
        bridge.execute {
            try {
                val root = context.cacheDir.canonicalFile
                var count = 0
                root.listFiles()?.forEach { file ->
                    if (file.canonicalPath.startsWith(root.path + java.io.File.separator)) {
                        if (!file.deleteRecursively()) throw IOException("部分缓存无法删除")
                        count++
                    }
                }
                call.resolve(JSObject().put("count", count))
            } catch (error: Exception) { call.reject("缓存清理未完成", error) }
        }
    }

    private fun release(resource: Closeable?) {
        try {
            resource?.close()
        } catch (error: Exception) {
            Log.w("Lanjian", "文件流关闭未完成", error)
        }
    }

    private fun releaseTransfers() {
        choosingDocument = false
        release(output?.writer)
        output = null
        release(share?.input)
        share = null
    }

    override fun handleOnDestroy() {
        bridge.execute { releaseTransfers() }
        super.handleOnDestroy()
    }

    @PluginMethod
    fun beginDocument(call: PluginCall) {
        // 此调用会被 Capacitor 保存到 Activity 实例状态；只允许很小的文件元信息。
        val name = call.getString("name")
        val mime = call.getString("mime")
        if (name.isNullOrBlank() || name.length > 255 || name.any { it in "/\\:*?\"<>|" || it.code < 32 } ||
            call.data.length() != 2 || (mime != "text/plain" && mime != "application/json")) {
            call.reject("文件名或文件类型无效")
            return
        }
        if (choosingDocument || output != null) {
            call.reject("有文件正在导出，请稍后再试")
            return
        }
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = mime
            putExtra(Intent.EXTRA_TITLE, name)
        }
        choosingDocument = true
        try {
            startActivityForResult(call, intent, "documentCreated")
        } catch (error: Exception) {
            choosingDocument = false
            call.reject("无法打开系统保存窗口", error)
        }
    }

    @ActivityCallback
    private fun documentCreated(call: PluginCall?, result: ActivityResult) {
        bridge.execute {
            val pending = choosingDocument
            choosingDocument = false
            if (call == null) return@execute
            if (!pending || call.callbackId == PluginCall.CALLBACK_ID_DANGLING) {
                call.reject("导出已中断，请重新选择保存位置")
                return@execute
            }
            if (result.resultCode != Activity.RESULT_OK) {
                call.resolve(JSObject().put("cancelled", true))
                return@execute
            }
            val uri = result.data?.data
            if (uri == null) {
                call.reject("系统未返回保存位置")
                return@execute
            }
            try {
                val stream = context.contentResolver.openOutputStream(uri, "wt")
                    ?: throw IOException("所选位置无法写入")
                val doc = Document(stream.bufferedWriter(Charsets.UTF_8))
                output = doc
                call.resolve(JSObject().put("cancelled", false).put("id", doc.id))
            } catch (error: Exception) {
                release(output?.writer)
                output = null
                call.reject("无法打开导出文件：" + error.message, error)
            }
        }
    }

    @PluginMethod
    fun writeDocument(call: PluginCall) {
        val doc = output
        if (doc == null || doc.id != call.getString("id")) {
            call.reject("导出已中断，请重试")
            return
        }
        try {
            val text = call.getString("text")
            if (text == null || text.length > WRITE_UNITS) throw IOException("导出数据块无效")
            doc.writer.write(text)
            call.resolve()
        } catch (error: Exception) {
            release(doc.writer)
            output = null
            call.reject("文件写入未完成：" + error.message, error)
        }
    }

    @PluginMethod
    fun closeDocument(call: PluginCall) {
        val doc = output
        if (doc == null || doc.id != call.getString("id")) {
            if (call.getBoolean("abort") == true) call.resolve() else call.reject("导出已中断，请重试")
            return
        }
        output = null
        try {
            // 关闭时将缓冲区写完，只有关闭成功后才向界面报告成功。
            doc.writer.close()
            call.resolve()
        } catch (error: Exception) {
            call.reject("文件未写入完成：" + error.message, error)
        }
    }

    @PluginMethod
    fun setKeepScreenOn(call: PluginCall) {
        val on = call.getBoolean("on", false) ?: false
        activity.runOnUiThread {
            if (on) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            call.resolve()
        }
    }

    @PluginMethod
    fun setBrightness(call: PluginCall) {
        val value = if (call.data.isNull("value")) null else call.getDouble("value")
        activity.runOnUiThread {
            val attributes = activity.window.attributes
            attributes.screenBrightness = value?.toFloat()?.coerceIn(0.01f, 1f)
                ?: WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
            activity.window.attributes = attributes
            call.resolve()
        }
    }

    @PluginMethod
    fun setImmersive(call: PluginCall) {
        val on = call.getBoolean("on", false) ?: false
        activity.runOnUiThread {
            val controller = WindowCompat.getInsetsController(activity.window, activity.window.decorView)
            if (on) {
                controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                controller.hide(WindowInsetsCompat.Type.systemBars())
            } else {
                controller.show(WindowInsetsCompat.Type.systemBars())
            }
            call.resolve()
        }
    }

    @PluginMethod
    fun getBattery(call: PluginCall) {
        val manager = context.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        call.resolve(
            JSObject()
                .put("level", manager.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY))
                .put("charging", manager.isCharging)
        )
    }

    @PluginMethod
    fun setTheme(call: PluginCall) {
        val paper = call.getString("paper")
        if (paper == null || !Regex("^#[0-9a-fA-F]{6}$").matches(paper)) {
            call.reject("主题颜色无效")
            return
        }
        val color = Color.parseColor(paper)
        val dark = call.getBoolean("dark", false) ?: false
        activity.runOnUiThread {
            themeColor = color
            darkTheme = dark
            applyNativeTheme()
            call.resolve()
        }
    }

    private fun handleShareIntent(intent: Intent?) {
        if (intent == null) return
        val uri: Uri? = when (intent.action) {
            Intent.ACTION_VIEW -> intent.data
            Intent.ACTION_SEND -> IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)
            else -> null
        }
        val text = if (intent.action == Intent.ACTION_SEND && uri == null) intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString() else null
        if (uri == null && text == null) return
        intent.action = null
        bridge.execute {
            if (share != null) {
                notifyListeners("shareReceived", JSObject().put("error", "正在读取上一个分享文件，请稍后重试"), true)
                return@execute
            }
            val result = try {
                val name = if (uri != null) sharedName(uri) else "分享的文本.txt"
                val input = if (uri != null) {
                    context.contentResolver.openInputStream(uri) ?: throw IOException("无法打开分享文件")
                } else {
                    text!!.byteInputStream()
                }
                val source = Share(input)
                share = source
                nextChunk(source).put("name", name)
            } catch (error: Exception) {
                release(share?.input)
                share = null
                JSObject().put("error", error.message ?: "无法读取分享文件")
            }
            notifyListeners("shareReceived", result, true)
        }
    }

    private fun sharedName(uri: Uri): String {
        if (uri.scheme != "content") throw IOException("请选择本地分享文件")
        var name = "导入的文本.txt"
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                if (!cursor.isNull(0)) name = cursor.getString(0)
                if (!cursor.isNull(1) && cursor.getLong(1) > SHARE_LIMIT) throw IOException("文件超过 32 MiB，暂不支持分享导入")
            }
        }
        return if (name.endsWith(".txt", ignoreCase = true)) name else "$name.txt"
    }

    // 保留原始编码。接收端处理完上一块后再拉下一块，避免完整字节数组及整本 Base64 同时驻留。
    private fun nextChunk(source: Share): JSObject {
        var size = 0
        while (size < source.buffer.size) {
            val count = source.input.read(source.buffer, size, source.buffer.size - size)
            if (count < 0) break
            if (count == 0) throw IOException("无法继续读取分享文件")
            size += count
            source.total += count
            if (source.total > SHARE_LIMIT) throw IOException("文件超过 32 MiB，暂不支持分享导入")
        }
        val result = JSObject().put("data", Base64.encodeToString(source.buffer, 0, size, Base64.NO_WRAP))
        if (size < source.buffer.size) {
            source.input.close()
            share = null
        } else {
            result.put("next", source.id)
        }
        return result
    }

    @PluginMethod
    fun readShare(call: PluginCall) {
        val source = share
        if (source == null || source.id != call.getString("id")) {
            call.reject("分享文件已失效，请重新分享")
            return
        }
        try {
            call.resolve(nextChunk(source))
        } catch (error: Exception) {
            release(source.input)
            share = null
            call.reject(error.message ?: "分享文件读取失败", error)
        }
    }

    @PluginMethod
    fun closeShare(call: PluginCall) {
        if (share?.id == call.getString("id")) {
            release(share?.input)
            share = null
        }
        call.resolve()
    }
}
