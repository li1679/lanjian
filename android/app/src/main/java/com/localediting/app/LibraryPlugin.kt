package com.localediting.app

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File

/** The path is private to this app; no SQL or paths come from the WebView. */
@CapacitorPlugin(name = "LanjianLibrary")
class LibraryPlugin : Plugin() {
    private val library by lazy { System.loadLibrary("lanjian_store") }
    private external fun request(path: String, message: String): String

    @PluginMethod
    fun transact(call: PluginCall) {
        bridge.execute {
            try {
                library
                val path = File(context.filesDir, "lanjian.sqlite3").absolutePath
                val response = JSObject(request(path, call.data.toString()))
                if (response.has("error")) call.reject(response.getString("error") ?: "读写书库失败")
                else call.resolve(response)
            } catch (error: Exception) {
                call.reject("书库读写未完成：" + error.message, error)
            } catch (error: UnsatisfiedLinkError) {
                call.reject("此设备无法加载澜笺存储引擎：" + error.message)
            }
        }
    }
}
