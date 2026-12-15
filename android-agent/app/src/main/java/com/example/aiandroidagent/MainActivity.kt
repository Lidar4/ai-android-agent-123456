package com.example.aiandroidagent

import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.text.input.PasswordVisualTransformation
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import com.example.aiandroidagent.accessibility.AIAccessibilityService
import com.example.aiandroidagent.agent.AgentAction
import com.example.aiandroidagent.agent.AgentOrchestrator
import com.example.aiandroidagent.agent.DeviceState
import com.example.aiandroidagent.ai.GeminiProvider
import com.example.aiandroidagent.automation.AppLauncher
import com.example.aiandroidagent.automation.DeviceActionExecutor
import com.example.aiandroidagent.security.ActionPolicy
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { AgentApp() }
    }

    @OptIn(ExperimentalMaterial3Api::class)
    @Composable
    private fun AgentApp() {
        var command by remember { mutableStateOf("") }
        var status by remember { mutableStateOf("Ready") }
        var goal by remember { mutableStateOf("") }
        var actions by remember { mutableStateOf<List<String>>(emptyList()) }
        var running by remember { mutableStateOf(false) }
        var backendUrl by remember { mutableStateOf("") }
        var backendToken by remember { mutableStateOf("") }
        var codingPrompt by remember { mutableStateOf("") }
        var codingTaskId by remember { mutableStateOf("") }
        var codingStatus by remember { mutableStateOf("Backend not configured") }
        var codingPlanText by remember { mutableStateOf("") }
        var codingBusy by remember { mutableStateOf(false) }
        val events = remember { mutableStateListOf<String>() }
        val scope = rememberCoroutineScope()
        val provider = remember { GeminiProvider() }
        val orchestrator = remember {
            AgentOrchestrator(
                provider,
                ActionPolicy(),
                DeviceActionExecutor(this@MainActivity, provider)::execute
            )
        }

        LaunchedEffect(Unit) {
            AIAccessibilityService.events.collect { event ->
                events.add(event)
                if (events.size > 80) events.removeAt(0)
                status = event
            }
        }

        MaterialTheme {
            Scaffold(topBar = { TopAppBar(title = { Text("AI Android Agent") }) }) { padding ->
                Column(
                    modifier = Modifier.fillMaxSize().padding(padding).padding(16.dp).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("Real Device Agent", style = MaterialTheme.typography.titleLarge)
                            Text(if (AIAccessibilityService.connected) "Automation: CONNECTED" else "Automation: NOT ENABLED")
                            Text("Status: $status")
                        }
                    }

                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            onClick = {
                                startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
                            },
                            modifier = Modifier.weight(1f)
                        ) { Text("Enable Automation") }
                        OutlinedButton(
                            onClick = {
                                orchestrator.cancel()
                                AIAccessibilityService.stopAgent()
                                running = false
                                status = "Stopped"
                            },
                            enabled = running,
                            modifier = Modifier.weight(1f)
                        ) { Text("Stop") }
                    }

                    OutlinedTextField(
                        value = command,
                        onValueChange = { command = it },
                        modifier = Modifier.fillMaxWidth(),
                        label = { Text("Command") },
                        placeholder = { Text("Try: open YouTube") },
                        enabled = !running
                    )

                    Button(
                        enabled = command.isNotBlank() && !running,
                        onClick = {
                            val input = command.trim()
                            running = true
                            status = "Planning..."
                            goal = ""
                            actions = emptyList()
                            events.clear()

                            scope.launch {
                                val planResult = provider.createPlan(input, DeviceState(accessibilityNodes = AIAccessibilityService.currentTexts()))
                                planResult.onSuccess { plan ->
                                    goal = plan.goal
                                    actions = plan.actions.map(::actionLabel)
                                    events.add("Plan ready: ${plan.actions.size} action(s)")

                                    val needsAccessibility = plan.actions.any {
                                        it !is AgentAction.OpenApp && it !is AgentAction.Wait && it !is AgentAction.Observe && it !is AgentAction.Stop
                                    }

                                    if (!AIAccessibilityService.connected && needsAccessibility) {
                                        status = "Enable Automation first for this task"
                                        events.add("This command needs Accessibility Automation. Tap Enable Automation, enable the service, then Run again.")
                                    } else if (!AIAccessibilityService.connected) {
                                        runSimplePlan(plan.actions, events) { message -> status = message }
                                    } else {
                                        status = "Executing..."
                                        orchestrator.run(
                                            input,
                                            { DeviceState(accessibilityNodes = AIAccessibilityService.currentTexts()) },
                                            { message ->
                                                events.add(message)
                                                if (events.size > 80) events.removeAt(0)
                                                status = message
                                            },
                                            simulate = false
                                        )
                                    }
                                }.onFailure {
                                    status = "Error: ${it.message ?: "Unable to create plan"}"
                                    events.add(status)
                                }
                                running = false
                            }
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        if (running) CircularProgressIndicator(strokeWidth = 2.dp) else Text("Run")
                    }

                    if (goal.isNotBlank()) {
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text("Goal", style = MaterialTheme.typography.titleMedium)
                                Text(goal)
                                Text("Action plan", style = MaterialTheme.typography.titleMedium)
                                Column(verticalArrangement = Arrangement.spacedBy(4.dp), modifier = Modifier.fillMaxWidth()) {
                                    actions.forEach { Text("• $it") }
                                }
                            }
                        }
                    }

                    if (events.isNotEmpty()) {
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("Live execution log", style = MaterialTheme.typography.titleMedium)
                                Column(verticalArrangement = Arrangement.spacedBy(3.dp), modifier = Modifier.fillMaxWidth()) {
                                    events.forEach { Text(it) }
                                }
                            }
                        }
                    }
                    
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("Cloud Coding Agent", style = MaterialTheme.typography.titleLarge)
                            Text("Send a software task to your hosted backend. The API token stays in memory and is not saved by this screen.")
                            OutlinedTextField(
                                value = backendUrl,
                                onValueChange = { backendUrl = it },
                                modifier = Modifier.fillMaxWidth(),
                                label = { Text("Backend HTTPS URL") },
                                placeholder = { Text("https://your-backend.example.com") },
                                singleLine = true,
                                enabled = !codingBusy
                            )
                            OutlinedTextField(
                                value = backendToken,
                                onValueChange = { backendToken = it },
                                modifier = Modifier.fillMaxWidth(),
                                label = { Text("Backend access token") },
                                visualTransformation = PasswordVisualTransformation(),
                                singleLine = true,
                                enabled = !codingBusy
                            )
                            OutlinedTextField(
                                value = codingPrompt,
                                onValueChange = { codingPrompt = it },
                                modifier = Modifier.fillMaxWidth(),
                                label = { Text("Software development task") },
                                placeholder = { Text("Describe what you want the AI developer to build or fix...") },
                                minLines = 3,
                                enabled = !codingBusy
                            )
                            Button(
                                onClick = {
                                    val base = backendUrl.trim().trimEnd('/')
                                    val token = backendToken.trim()
                                    val prompt = codingPrompt.trim()
                                    if (!base.startsWith("https://") || token.isBlank() || prompt.isBlank()) {
                                        codingStatus = "Enter a valid HTTPS backend URL, access token, and task."
                                    } else {
                                        codingBusy = true
                                        codingStatus = "Saving task..."
                                        codingPlanText = ""
                                        codingTaskId = ""
                                        scope.launch {
                                            try {
                                                val created = withContext(Dispatchers.IO) {
                                                    postCodingAgentJson(base, "/coding/tasks", token, JSONObject().put("prompt", prompt))
                                                }
                                                codingTaskId = created.getJSONObject("task").getString("id")
                                                codingStatus = "Task saved. Asking Gemini for a plan..."
                                                val planned = withContext(Dispatchers.IO) {
                                                    postCodingAgentJson(base, "/coding/tasks/$codingTaskId/plan", token, JSONObject())
                                                }
                                                val plan = planned.optJSONObject("plan")
                                                codingPlanText = buildString {
                                                    append(plan?.optString("summary", "Plan saved.") ?: "Plan saved.")
                                                    val steps = plan?.optJSONArray("steps")
                                                    if (steps != null) {
                                                        for (index in 0 until steps.length()) {
                                                            val step = steps.optJSONObject(index) ?: continue
                                                            append("\n\n")
                                                            append(index + 1)
                                                            append(". ")
                                                            append(step.optString("title"))
                                                            append(": ")
                                                            append(step.optString("description"))
                                                        }
                                                    }
                                                }
                                                codingStatus = "Plan saved. Execution worker is not installed yet."
                                            } catch (error: Exception) {
                                                codingStatus = "Task $codingTaskId saved if an ID is shown. ${error.message ?: "Request failed"}"
                                            } finally {
                                                codingBusy = false
                                            }
                                        }
                                    }
                                },
                                enabled = !codingBusy && codingPrompt.isNotBlank(),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                if (codingBusy) CircularProgressIndicator(strokeWidth = 2.dp) else Text("Create Task & Generate Plan")
                            }
                            if (codingTaskId.isNotBlank()) {
                                Text("Task ID: $codingTaskId", style = MaterialTheme.typography.bodySmall)
                                OutlinedButton(
                                    onClick = {
                                        val base = backendUrl.trim().trimEnd('/')
                                        val token = backendToken.trim()
                                        if (!base.startsWith("https://") || token.isBlank()) {
                                            codingStatus = "Enter a valid HTTPS backend URL and access token."
                                        } else {
                                            codingBusy = true
                                            codingStatus = "Refreshing task status..."
                                            scope.launch {
                                                try {
                                                    val result = withContext(Dispatchers.IO) {
                                                        getCodingAgentJson(base, "/coding/tasks/$codingTaskId", token)
                                                    }
                                                    val task = result.optJSONObject("task")
                                                    codingStatus = "Task status: " + (task?.optString("status") ?: "Unknown")
                                                    val summary = task?.optString("summary").orEmpty()
                                                    if (summary.isNotBlank()) codingPlanText = summary
                                                    val error = task?.optString("lastError").orEmpty()
                                                    if (error.isNotBlank()) codingStatus += " — $error"
                                                } catch (error: Exception) {
                                                    codingStatus = error.message ?: "Could not refresh task status."
                                                } finally {
                                                    codingBusy = false
                                                }
                                            }
                                        }
                                    },
                                    enabled = !codingBusy,
                                    modifier = Modifier.fillMaxWidth()
                                ) { Text("Refresh Task Status") }
                                OutlinedButton(
                                    onClick = {
                                        val base = backendUrl.trim().trimEnd('/')
                                        val token = backendToken.trim()
                                        if (!base.startsWith("https://") || token.isBlank()) {
                                            codingStatus = "Enter a valid HTTPS backend URL and access token."
                                        } else {
                                            codingBusy = true
                                            codingStatus = "Re-queueing saved task..."
                                            scope.launch {
                                                try {
                                                    withContext(Dispatchers.IO) {
                                                        postCodingAgentJson(base, "/coding/tasks/$codingTaskId/resume", token, JSONObject())
                                                    }
                                                    val planned = withContext(Dispatchers.IO) {
                                                        postCodingAgentJson(base, "/coding/tasks/$codingTaskId/plan", token, JSONObject())
                                                    }
                                                    val plan = planned.optJSONObject("plan")
                                                    codingPlanText = plan?.optString("summary", "Plan saved.") ?: "Plan saved."
                                                    codingStatus = "Task re-queued and plan generated. Execution worker is not installed yet."
                                                } catch (error: Exception) {
                                                    codingStatus = error.message ?: "Could not resume task."
                                                } finally {
                                                    codingBusy = false
                                                }
                                            }
                                        }
                                    },
                                    enabled = !codingBusy,
                                    modifier = Modifier.fillMaxWidth()
                                ) { Text("Resume Task & Generate Plan") }
                            }
                            Text("Status: $codingStatus", style = MaterialTheme.typography.bodyMedium)
                            if (codingPlanText.isNotBlank()) {
                                Text("AI Plan", style = MaterialTheme.typography.titleMedium)
                                Text(codingPlanText)
                            }
                        }
                    }
                }
            }
        }
    }

    private suspend fun runSimplePlan(
        actions: List<AgentAction>,
        events: MutableList<String>,
        onStatus: (String) -> Unit
    ) {
        for (action in actions) {
            when (action) {
                is AgentAction.OpenApp -> {
                    events.add("Opening ${action.packageName}...")
                    AppLauncher(this).launch(action.packageName)
                        .onSuccess { onStatus("Opened ${action.packageName}") }
                        .onFailure { onStatus("Could not open ${action.packageName}: ${it.message ?: "not installed"}") }
                }
                is AgentAction.Wait -> kotlinx.coroutines.delay(action.milliseconds.coerceIn(0L, 30_000L))
                is AgentAction.Observe -> events.add("Observation skipped: Automation service is not enabled")
                is AgentAction.Stop -> return
                else -> return
            }
        }
        onStatus("Task complete")
        events.add("Task complete")
    }

    private fun actionLabel(action: AgentAction): String = when (action) {
        is AgentAction.OpenApp -> "Open app: ${action.packageName}"
        is AgentAction.Wait -> "Wait ${action.milliseconds} ms"
        is AgentAction.Observe -> "Observe current screen"
        is AgentAction.ClickText -> "Click text: ${action.text}"
        is AgentAction.ClickDescription -> "Click description: ${action.description}"
        is AgentAction.ClickCoordinate -> "Click coordinate: ${action.x}, ${action.y}"
        is AgentAction.Swipe -> "Swipe ${action.x1},${action.y1} → ${action.x2},${action.y2}"
        is AgentAction.Scroll -> "Scroll ${if (action.forward) "forward" else "backward"}"
        is AgentAction.TypeText -> "Type text: ${action.text}"
        is AgentAction.Back -> "Press Back"
        is AgentAction.Home -> "Press Home"
        is AgentAction.Recents -> "Open Recents"
        is AgentAction.ScreenAnalyze -> "Analyze screen"
        is AgentAction.AskUserConfirmation -> "Ask confirmation: ${action.prompt}"
        is AgentAction.Stop -> "Stop"
    }
}

 
private fun postCodingAgentJson(
    baseUrl: String,
    path: String,
    token: String,
    body: JSONObject
): JSONObject {
    val connection = (URL(baseUrl + path).openConnection() as HttpURLConnection).apply {
        requestMethod = "POST"
        connectTimeout = 15_000
        readTimeout = 90_000
        doOutput = true
        setRequestProperty("Authorization", "Bearer $token")
        setRequestProperty("Content-Type", "application/json; charset=utf-8")
    }
    try {
        connection.outputStream.use { output ->
            output.write(body.toString().toByteArray(Charsets.UTF_8))
        }
        val statusCode = connection.responseCode
        val stream = if (statusCode in 200..299) connection.inputStream else connection.errorStream
        val responseText = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
        val response = if (responseText.isBlank()) JSONObject() else JSONObject(responseText)
        if (statusCode !in 200..299) {
            throw IllegalStateException(response.optString("error", "Backend request failed (HTTP $statusCode)"))
        }
        return response
    } finally {
        connection.disconnect()
    }
}

private fun getCodingAgentJson(
    baseUrl: String,
    path: String,
    token: String
): JSONObject {
    val connection = (URL(baseUrl + path).openConnection() as HttpURLConnection).apply {
        requestMethod = "GET"
        connectTimeout = 15_000
        readTimeout = 30_000
        setRequestProperty("Authorization", "Bearer $token")
        setRequestProperty("Accept", "application/json")
    }
    try {
        val statusCode = connection.responseCode
        val stream = if (statusCode in 200..299) connection.inputStream else connection.errorStream
        val responseText = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
        val response = if (responseText.isBlank()) JSONObject() else JSONObject(responseText)
        if (statusCode !in 200..299) {
            throw IllegalStateException(response.optString("error", "Backend request failed (HTTP $statusCode)"))
        }
        return response
    } finally {
        connection.disconnect()
    }
}

