import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

async function waitForApi(baseUrl, process) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (process.exitCode !== null) throw new Error('Task API exited before it became ready.')
    try {
      const response = await fetch(`${baseUrl}/api/health`)
      if (response.ok) return
    } catch {
      await delay(100)
    }
  }
  throw new Error('Task API did not become ready in time.')
}

test('task API validates, creates, updates, persists, and deletes tasks', async () => {
  const dataDirectory = await mkdtemp(join(tmpdir(), 'daymark-api-'))
  const dataFile = join(dataDirectory, 'tasks.json')
  const reservation = createServer()
  await new Promise((resolve, reject) => {
    reservation.once('error', reject)
    reservation.listen(0, '127.0.0.1', resolve)
  })
  const address = reservation.address()
  assert(address && typeof address !== 'string')
  const port = address.port
  await new Promise((resolve, reject) => {
    reservation.close((error) => error ? reject(error) : resolve(undefined))
  })

  const projectDirectory = fileURLToPath(new URL('../', import.meta.url))
  const serverProcess = spawn(process.execPath, ['server/index.js'], {
    cwd: projectDirectory,
    env: { ...process.env, PORT: String(port), TASKS_FILE: dataFile },
    stdio: 'ignore',
  })
  const baseUrl = `http://127.0.0.1:${port}`

  try {
    await waitForApi(baseUrl, serverProcess)
    const initialResponse = await fetch(`${baseUrl}/api/tasks`)
    const initialTasks = await initialResponse.json()
    assert.equal(initialResponse.status, 200)
    assert.equal(initialTasks.length, 6)

    const invalidResponse = await fetch(`${baseUrl}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '   ' }),
    })
    assert.equal(invalidResponse.status, 400)
    assert.match((await invalidResponse.json()).error, /Title/)

    const createResponse = await fetch(`${baseUrl}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: ' Write API tests ', dueDate: null }),
    })
    assert.equal(createResponse.status, 201)
    const createdTask = await createResponse.json()
    assert.equal(createdTask.title, 'Write API tests')
    assert.equal(createdTask.project, 'Personal')

    const updateResponse = await fetch(`${baseUrl}/api/tasks/${createdTask.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'done' }),
    })
    assert.equal(updateResponse.status, 200)
    assert.equal((await updateResponse.json()).status, 'done')

    const persistedTasks = JSON.parse(await readFile(dataFile, 'utf8'))
    assert.equal(persistedTasks.find((task) => task.id === createdTask.id).status, 'done')

    const deleteResponse = await fetch(`${baseUrl}/api/tasks/${createdTask.id}`, { method: 'DELETE' })
    assert.equal(deleteResponse.status, 204)
    const missingResponse = await fetch(`${baseUrl}/api/tasks/${createdTask.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'todo' }),
    })
    assert.equal(missingResponse.status, 404)
  } finally {
    serverProcess.kill()
    await new Promise((resolve) => {
      if (serverProcess.exitCode !== null) resolve(undefined)
      else serverProcess.once('exit', resolve)
    })
    await rm(dataDirectory, { recursive: true, force: true })
  }
})
