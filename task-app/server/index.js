import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'

const serverDirectory = dirname(fileURLToPath(import.meta.url))
const dataFile = process.env.TASKS_FILE || join(serverDirectory, 'data', 'tasks.json')
const port = Number(process.env.PORT) || 3001

const today = new Date()
const dateAfter = (days) => {
  const date = new Date(today)
  date.setDate(date.getDate() + days)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

const seedTasks = [
  {
    id: randomUUID(),
    title: 'Review the brand refresh concepts',
    description: 'Share feedback on the latest directions before the team sync.',
    status: 'in-progress',
    priority: 'high',
    project: 'Design',
    dueDate: dateAfter(0),
  },
  {
    id: randomUUID(),
    title: 'Prepare notes for the product sync',
    description: 'Pull together the open questions and last week’s decisions.',
    status: 'todo',
    priority: 'medium',
    project: 'Work',
    dueDate: dateAfter(0),
  },
  {
    id: randomUUID(),
    title: 'Send the project update',
    description: 'A quick progress update for everyone on the team.',
    status: 'todo',
    priority: 'low',
    project: 'Work',
    dueDate: dateAfter(1),
  },
  {
    id: randomUUID(),
    title: 'Book a table for Friday',
    description: 'Find somewhere new for dinner with friends.',
    status: 'todo',
    priority: 'low',
    project: 'Personal',
    dueDate: dateAfter(2),
  },
  {
    id: randomUUID(),
    title: 'Tidy up the component library',
    description: 'Document the latest button and input variants.',
    status: 'done',
    priority: 'medium',
    project: 'Design',
    dueDate: dateAfter(0),
  },
  {
    id: randomUUID(),
    title: 'Plan next week’s priorities',
    description: '',
    status: 'todo',
    priority: 'medium',
    project: 'Personal',
    dueDate: dateAfter(3),
  },
].map((task) => ({ ...task, createdAt: new Date().toISOString() }))

mkdirSync(dirname(dataFile), { recursive: true })
try {
  readFileSync(dataFile, 'utf8')
} catch (error) {
  if (error.code !== 'ENOENT') throw error
  writeFileSync(dataFile, `${JSON.stringify(seedTasks, null, 2)}\n`, 'utf8')
}

function readTasks() {
  return JSON.parse(readFileSync(dataFile, 'utf8'))
}

function writeTasks(tasks) {
  const temporaryFile = `${dataFile}.tmp`
  writeFileSync(temporaryFile, `${JSON.stringify(tasks, null, 2)}\n`, 'utf8')
  renameSync(temporaryFile, dataFile)
}

const statuses = new Set(['todo', 'in-progress', 'done'])
const priorities = new Set(['low', 'medium', 'high'])
const editableFields = ['title', 'description', 'status', 'priority', 'project', 'dueDate']

function validateTaskFields(input, partial = false) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return 'A task object is required.'
  }
  if (Object.keys(input).some((field) => !editableFields.includes(field))) {
    return 'Task contains unsupported fields.'
  }
  if (partial && !editableFields.some((field) => field in input)) {
    return 'At least one editable task field is required.'
  }

  if (!partial || 'title' in input) {
    if (typeof input.title !== 'string' || !input.title.trim() || input.title.trim().length > 120) {
      return 'Title must be between 1 and 120 characters.'
    }
  }
  if ('description' in input && (typeof input.description !== 'string' || input.description.length > 500)) {
    return 'Description must be 500 characters or fewer.'
  }
  if ('status' in input && !statuses.has(input.status)) {
    return 'Status must be todo, in-progress, or done.'
  }
  if ('priority' in input && !priorities.has(input.priority)) {
    return 'Priority must be low, medium, or high.'
  }
  if ('project' in input && (typeof input.project !== 'string' || !input.project.trim() || input.project.trim().length > 40)) {
    return 'Project must be between 1 and 40 characters.'
  }
  if ('dueDate' in input && input.dueDate !== null) {
    if (typeof input.dueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) {
      return 'Due date must be a valid YYYY-MM-DD date or null.'
    }
    const date = new Date(`${input.dueDate}T00:00:00.000Z`)
    if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== input.dueDate) {
      return 'Due date must be a valid YYYY-MM-DD date or null.'
    }
  }
  return null
}

const app = express()
app.use(express.json({ limit: '16kb' }))

app.get('/api/health', (_request, response) => {
  response.json({ status: 'ok' })
})

app.get('/api/tasks', (_request, response, next) => {
  try {
    response.json(readTasks())
  } catch (error) {
    next(error)
  }
})

app.post('/api/tasks', (request, response, next) => {
  const validationError = validateTaskFields(request.body)
  if (validationError) return response.status(400).json({ error: validationError })

  try {
    const task = {
      id: randomUUID(),
      title: request.body.title.trim(),
      description: (request.body.description || '').trim(),
      status: request.body.status || 'todo',
      priority: request.body.priority || 'medium',
      project: (request.body.project || 'Personal').trim(),
      dueDate: request.body.dueDate || null,
      createdAt: new Date().toISOString(),
    }
    const tasks = readTasks()
    tasks.unshift(task)
    writeTasks(tasks)
    response.status(201).json(task)
  } catch (error) {
    next(error)
  }
})

app.patch('/api/tasks/:id', (request, response, next) => {
  const validationError = validateTaskFields(request.body, true)
  if (validationError) return response.status(400).json({ error: validationError })

  const updates = Object.fromEntries(
    editableFields.filter((field) => field in request.body).map((field) => [field, request.body[field]]),
  )
  if (typeof updates.title === 'string') updates.title = updates.title.trim()
  if (typeof updates.description === 'string') updates.description = updates.description.trim()
  if (typeof updates.project === 'string') updates.project = updates.project.trim()

  try {
    const tasks = readTasks()
    const index = tasks.findIndex((task) => task.id === request.params.id)
    if (index === -1) return response.status(404).json({ error: 'Task not found.' })

    tasks[index] = { ...tasks[index], ...updates, updatedAt: new Date().toISOString() }
    writeTasks(tasks)
    response.json(tasks[index])
  } catch (error) {
    next(error)
  }
})

app.delete('/api/tasks/:id', (request, response, next) => {
  try {
    const tasks = readTasks()
    const remainingTasks = tasks.filter((task) => task.id !== request.params.id)
    if (remainingTasks.length === tasks.length) {
      return response.status(404).json({ error: 'Task not found.' })
    }
    writeTasks(remainingTasks)
    response.status(204).end()
  } catch (error) {
    next(error)
  }
})

app.use((error, _request, response, _next) => {
  console.error(error)
  if (response.headersSent) return
  response.status(error.status || 500).json({
    error: error.status ? error.message : 'An unexpected server error occurred.',
  })
})

app.listen(port, () => {
  console.log(`Task API listening on http://localhost:${port}`)
})
