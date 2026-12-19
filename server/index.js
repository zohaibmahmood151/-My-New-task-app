
import { randomUUID } from 'node:crypto'
import express from 'express'
import dynamodb from '../dynamodb.js'
import {
  ScanCommand,
  PutCommand,
  GetCommand,
  UpdateCommand,
  DeleteCommand,
} from '@aws-sdk/lib-dynamodb'

const TABLE_NAME = 'Tasks'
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
    title: 'Review the brand refresh concepts',
    description: 'Share feedback on the latest directions before the team sync.',
    status: 'in-progress',
    priority: 'high',
    project: 'Design',
    dueDate: dateAfter(0),
  },
  {
    title: 'Prepare notes for the product sync',
    description: 'Pull together the open questions and last week’s decisions.',
    status: 'todo',
    priority: 'medium',
    project: 'Work',
    dueDate: dateAfter(0),
  },
  {
    title: 'Send the project update',
    description: 'A quick progress update for everyone on the team.',
    status: 'todo',
    priority: 'low',
    project: 'Work',
    dueDate: dateAfter(1),
  },
  {
    title: 'Book a table for Friday',
    description: 'Find somewhere new for dinner with friends.',
    status: 'todo',
    priority: 'low',
    project: 'Personal',
    dueDate: dateAfter(2),
  },
  {
    title: 'Tidy up the component library',
    description: 'Document the latest button and input variants.',
    status: 'done',
    priority: 'medium',
    project: 'Design',
    dueDate: dateAfter(0),
  },
  {
    title: 'Plan next week’s priorities',
    description: '',
    status: 'todo',
    priority: 'medium',
    project: 'Personal',
    dueDate: dateAfter(3),
  },
].map((task) => ({
  ...task,
  id: randomUUID(),
  createdAt: new Date().toISOString(),
}))

async function initializeDatabase() {
  const result = await dynamodb.send(
    new ScanCommand({
      TableName: TABLE_NAME,
      ProjectionExpression: 'id',
      Limit: 1,
    }),
  )

  if (!result.Items || result.Items.length === 0) {
    for (const task of seedTasks) {
      await dynamodb.send(
        new PutCommand({
          TableName: TABLE_NAME,
          Item: task,
        }),
      )
    }
    console.log('Initial tasks inserted into DynamoDB.')
  } else {
    console.log('DynamoDB already contains tasks. Seed skipped.')
  }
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

app.get('/api/tasks', async (_request, response, next) => {
  try {
    const result = await dynamodb.send(
      new ScanCommand({
        TableName: TABLE_NAME,
      }),
    )

    response.json(result.Items || [])
  } catch (error) {
    next(error)
  }
})

app.post('/api/tasks', async (request, response, next) => {
  const validationError = validateTaskFields(request.body)

  if (validationError) {
    return response.status(400).json({ error: validationError })
  }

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

    await dynamodb.send(
      new PutCommand({
        TableName: TABLE_NAME,
        Item: task,
      }),
    )

    response.status(201).json(task)
  } catch (error) {
    next(error)
  }
})

app.patch('/api/tasks/:id', async (request, response, next) => {
  const validationError = validateTaskFields(request.body, true)

  if (validationError) {
    return response.status(400).json({ error: validationError })
  }

  const updates = Object.fromEntries(
    editableFields
      .filter((field) => field in request.body)
      .map((field) => [field, request.body[field]]),
  )

  if (typeof updates.title === 'string') updates.title = updates.title.trim()
  if (typeof updates.description === 'string') updates.description = updates.description.trim()
  if (typeof updates.project === 'string') updates.project = updates.project.trim()

  try {
    const existing = await dynamodb.send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: { id: request.params.id },
      }),
    )

    if (!existing.Item) {
      return response.status(404).json({ error: 'Task not found.' })
    }

    const expressionNames = {}
    const expressionValues = {}
    const updateExpressions = []

    for (const [field, value] of Object.entries(updates)) {
      expressionNames[`#${field}`] = field
      expressionValues[`:${field}`] = value
      updateExpressions.push(`#${field} = :${field}`)
    }

    expressionNames['#updatedAt'] = 'updatedAt'
    expressionValues[':updatedAt'] = new Date().toISOString()
    updateExpressions.push('#updatedAt = :updatedAt')

    const result = await dynamodb.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { id: request.params.id },
        UpdateExpression: `SET ${updateExpressions.join(', ')}`,
        ExpressionAttributeNames: expressionNames,
        ExpressionAttributeValues: expressionValues,
        ConditionExpression: 'attribute_exists(id)',
        ReturnValues: 'ALL_NEW',
      }),
    )

    response.json(result.Attributes)
  } catch (error) {
    if (error.name === 'ConditionalCheckFailedException') {
      return response.status(404).json({ error: 'Task not found.' })
    }
    next(error)
  }
})

app.delete('/api/tasks/:id', async (request, response, next) => {
  try {
    await dynamodb.send(
      new DeleteCommand({
        TableName: TABLE_NAME,
        Key: { id: request.params.id },
        ConditionExpression: 'attribute_exists(id)',
      }),
    )

    response.status(204).end()
  } catch (error) {
    if (error.name === 'ConditionalCheckFailedException') {
      return response.status(404).json({ error: 'Task not found.' })
    }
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

async function startServer() {
  try {
    await initializeDatabase()

    app.listen(port, () => {
      console.log(`Task API listening on http://localhost:${port}`)
    })
  } catch (error) {
    console.error('Failed to initialize Task API:', error)
    process.exit(1)
  }
}

startServer()
