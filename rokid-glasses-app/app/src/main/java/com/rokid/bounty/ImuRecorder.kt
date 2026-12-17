package com.rokid.bounty

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import java.io.BufferedWriter
import java.io.File
import java.io.FileWriter
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class ImuRecorder(context: Context) {
    private val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    private var thread: HandlerThread? = null
    private var handler: Handler? = null
    private var writer: BufferedWriter? = null
    private var startElapsedNs: Long = 0L
    private var active = false

    private val listener = object : SensorEventListener {
        override fun onSensorChanged(event: SensorEvent) {
            if (!active) return
            val out = writer ?: return
            val kind = when (event.sensor.type) {
                Sensor.TYPE_ACCELEROMETER -> "acc"
                Sensor.TYPE_GYROSCOPE -> "gyro"
                Sensor.TYPE_GRAVITY -> "grav"
                Sensor.TYPE_GAME_ROTATION_VECTOR -> "quat"
                else -> return
            }
            val relMs = (event.timestamp - startElapsedNs) / 1_000_000.0
            val v = event.values
            val valuesJson = buildString {
                append('[')
                val count = minOf(v.size, 4)
                for (i in 0 until count) {
                    if (i > 0) append(',')
                    append(String.format(Locale.US, "%.6f", v[i]))
                }
                append(']')
            }
            out.write(
                "{\"kind\":\"$kind\",\"ts_ns\":${event.timestamp},\"t_ms\":${
                    String.format(Locale.US, "%.3f", relMs)
                },\"v\":$valuesJson}\n"
            )
        }

        override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
    }

    fun start(outputFile: File) {
        stop()
        val ht = HandlerThread("rokid-imu-recorder").apply { start() }
        val h = Handler(ht.looper)
        thread = ht
        handler = h

        try {
            writer = BufferedWriter(FileWriter(outputFile), 32 * 1024)
            startElapsedNs = SystemClock.elapsedRealtimeNanos()
            active = true

            val types = intArrayOf(
                Sensor.TYPE_ACCELEROMETER,
                Sensor.TYPE_GYROSCOPE,
                Sensor.TYPE_GRAVITY,
                Sensor.TYPE_GAME_ROTATION_VECTOR,
            )
            val imuPeriod100HzUs = 10_000
            for (type in types) {
                val sensor = sensorManager.getDefaultSensor(type)
                    ?: throw IllegalStateException("Required IMU sensor type $type missing on hardware")
                val ok = sensorManager.registerListener(listener, sensor, imuPeriod100HzUs, h)
                if (!ok) {
                    throw IllegalStateException("Failed to register 100Hz listener for sensor type $type")
                }
            }
        } catch (t: Throwable) {
            stop()
            throw t
        }
    }

    fun stop() {
        sensorManager.unregisterListener(listener)
        val h = handler
        val ht = thread
        if (h != null) {
            val latch = CountDownLatch(1)
            h.post {
                active = false
                runCatching { writer?.flush() }
                runCatching { writer?.close() }
                writer = null
                latch.countDown()
            }
            latch.await(1500, TimeUnit.MILLISECONDS)
        } else {
            active = false
            runCatching { writer?.close() }
            writer = null
        }
        ht?.quitSafely()
        handler = null
        thread = null
    }
}
