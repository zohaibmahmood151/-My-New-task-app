import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import {
  ArrowDownWideNarrow,
  ArrowUpRight,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  Circle,
  Clock3,
  FolderKanban,
  LayoutGrid,
  ListTodo,
  Plus,
  Search,
  Sparkles,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react'
import './App.css'

type TaskStatus = 'todo' | 'in-progress' | 'done'
type Priority = 'low' | 'medium' | 'high'
type Page = 'today' | 'upcoming' | 'all' | 'completed'

type Task = {
  id: string
  title: string
  description: string
  status: TaskStatus
  priority: Priority
  project: string
  dueDate: string | null
  createdAt: string
}

type TaskInput = Omit<Task, 'id' | 'createdAt'>
type StatusFilter = 'all' | 'todo' | 'in-progress' | 'done'
const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ?? ''
).replace(/\/+$/, '')

async function request<T>(path: string, init?: RequestInit): Promise<T> {
const response = await fetch(`${API_BASE_URL}/api${path}`, {
  ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  })

  if (!response.ok) {
    const result = await response.json().catch(() => null) as { error?: string } | null
    throw new Error(result?.error ?? `Request failed (${response.status}).`)
  }

  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

const pageDetails: Record<Page, { title: string; subtitle: string }> = {
  today: { title: 'My day', subtitle: 'A little progress adds up. Let’s make today count.' },
  upcoming: { title: 'Upcoming', subtitle: 'A look at what’s coming up next.' },
  all: { title: 'All tasks', subtitle: 'Everything you’re working on, all in one place.' },
  completed: { title: 'Completed', subtitle: 'Look at you go. Here’s what you’ve finished.' },
}

const dateFormatter = new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric' })
const currentDate = new Date()
const todayString = new Date(currentDate.getTime() - currentDate.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
const tomorrow = new Date(currentDate)
tomorrow.setDate(tomorrow.getDate() + 1)
const tomorrowString = new Date(tomorrow.getTime() - tomorrow.getTimezoneOffset() * 60000).toISOString().slice(0, 10)

function formatDueDate(date: string | null) {
  if (!date) return 'No due date'
  const due = new Date(`${date}T00:00:00`)
  if (date === todayString) return 'Today'
  return date === tomorrowString ? 'Tomorrow' : new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(due)
}

function App() {
  const [tasks, setTasks] = useState<Task[]>([])
  const [page, setPage] = useState<Page>('today')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [projectFilter, setProjectFilter] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [sortDescending, setSortDescending] = useState(false)
  const [dialogTask, setDialogTask] = useState<Task | null | undefined>(undefined)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    request<Task[]>('/tasks')
      .then((loadedTasks) => {
        if (active) {
          setTasks(loadedTasks)
          setError('')
        }
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load tasks.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'n') {
        event.preventDefault()
        setDialogTask(null)
      }
    }

    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [])

  const projects = useMemo(() => [...new Set(tasks.map((task) => task.project))].sort(), [tasks])
  const activeToday = tasks.filter((task) => task.dueDate === todayString && task.status !== 'done')
  const completedToday = tasks.filter((task) => task.dueDate === todayString && task.status === 'done')
  const finishedCount = tasks.filter((task) => task.status === 'done').length

  const visibleTasks = useMemo(() => {
    const direction = sortDescending ? -1 : 1
    return tasks
      .filter((task) => {
        if (page === 'today' && (task.dueDate !== todayString || task.status === 'done')) return false
        if (page === 'upcoming' && (!task.dueDate || task.dueDate <= todayString || task.status === 'done')) return false
        if (page === 'completed' && task.status !== 'done') return false
        if (page !== 'completed' && statusFilter !== 'all' && task.status !== statusFilter) return false
        if (projectFilter && task.project !== projectFilter) return false
        const searchText = `${task.title} ${task.description} ${task.project}`.toLowerCase()
        return searchText.includes(query.trim().toLowerCase())
      })
      .sort((a, b) => {
        if (a.status === 'done' && b.status !== 'done') return 1
        if (b.status === 'done' && a.status !== 'done') return -1
        if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return direction * a.dueDate.localeCompare(b.dueDate)
        if (a.dueDate && !b.dueDate) return direction
        if (!a.dueDate && b.dueDate) return -direction
        return direction * b.createdAt.localeCompare(a.createdAt)
      })
  }, [tasks, page, statusFilter, projectFilter, query, sortDescending])

  async function toggleTask(task: Task) {
    const status: TaskStatus = task.status === 'done' ? 'todo' : 'done'
    try {
      const updated = await request<Task>(`/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      })
      setTasks((current) => current.map((item) => item.id === task.id ? updated : item))
      setError('')
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Could not update task.')
    }
  }

  async function deleteTask(task: Task) {
    try {
      await request<void>(`/tasks/${task.id}`, { method: 'DELETE' })
      setTasks((current) => current.filter((item) => item.id !== task.id))
      setError('')
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Could not delete task.')
    }
  }

  async function saveTask(input: TaskInput) {
    setSaving(true)
    try {
      if (dialogTask) {
        const updated = await request<Task>(`/tasks/${dialogTask.id}`, {
          method: 'PATCH',
          body: JSON.stringify(input),
        })
        setTasks((current) => current.map((task) => task.id === updated.id ? updated : task))
      } else {
        const created = await request<Task>('/tasks', {
          method: 'POST',
          body: JSON.stringify(input),
        })
        setTasks((current) => [created, ...current])
      }
      setDialogTask(undefined)
      setError('')
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save task.')
    } finally {
      setSaving(false)
    }
  }

  const currentPage = pageDetails[page]

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" aria-label="Daymark home" onClick={(event) => { event.preventDefault(); setPage('today') }}>
          <span className="brand-mark"><CheckCheck size={19} strokeWidth={2.5} /></span>
          <span>daymark<span className="brand-period">.</span></span>
        </a>

        <button className="create-button" onClick={() => setDialogTask(null)}>
          <Plus size={18} strokeWidth={2.5} />
          <span>New task</span>
          <span className="shortcut">Ctrl N</span>
        </button>

        <div className="sidebar-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Main navigation">
          <NavItem active={page === 'today'} icon={<Sparkles size={17} />} label="My day" count={activeToday.length} onClick={() => { setPage('today'); setProjectFilter(null) }} />
          <NavItem active={page === 'upcoming'} icon={<CalendarDays size={17} />} label="Upcoming" onClick={() => { setPage('upcoming'); setProjectFilter(null) }} />
          <NavItem active={page === 'all'} icon={<LayoutGrid size={17} />} label="All tasks" onClick={() => { setPage('all'); setProjectFilter(null) }} />
          <NavItem active={page === 'completed'} icon={<Check size={17} />} label="Completed" count={finishedCount} onClick={() => { setPage('completed'); setProjectFilter(null) }} />
        </nav>

        <div className="project-heading"><span className="sidebar-label">YOUR PROJECTS</span></div>
        <nav className="project-nav" aria-label="Projects">
          {projects.map((project, index) => (
            <button key={project} className={`project-link ${projectFilter === project ? 'active' : ''}`} onClick={() => { setPage('all'); setProjectFilter(projectFilter === project ? null : project) }}>
              <span className={`project-dot dot-${index % 4}`} />
              <span>{project}</span>
              <span className="project-count">{tasks.filter((task) => task.project === project && task.status !== 'done').length}</span>
            </button>
          ))}
          {projects.length === 0 && <span className="empty-projects">Your projects will show up here.</span>}
        </nav>

        <div className="sidebar-bottom">
          <div className="sidebar-tip">
            <span className="tip-icon"><Sparkles size={16} /></span>
            <p>A little progress<br />is still progress.</p>
            <span className="tip-caption">You’ve got this!</span>
          </div>
          <div className="profile">
            <div className="avatar">Y</div>
            <div className="profile-copy"><strong>Your workspace</strong><span>Personal plan</span></div>
            <button className="icon-button profile-menu" aria-label="Workspace options"><ChevronDown size={16} /></button>
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb"><span>Workspace</span><span className="breadcrumb-divider">/</span><strong>{projectFilter ?? currentPage.title}</strong></div>
          <div className="topbar-right">
            <div className="date-chip"><CalendarDays size={15} />{dateFormatter.format(currentDate)}</div>
            <span className="topbar-avatar">Y</span>
          </div>
        </header>

        <div className="page-content">
          <section className="welcome">
            <div className="welcome-copy">
              <div className="eyebrow"><span className="eyebrow-dot" /> YOUR PERSONAL SPACE</div>
              <h1>{projectFilter ?? currentPage.title}<span className="heading-period">.</span></h1>
              <p>{projectFilter ? `Everything on your ${projectFilter} project.` : currentPage.subtitle}</p>
            </div>
            <button className="primary-button" onClick={() => setDialogTask(null)}><Plus size={17} strokeWidth={2.5} /> Add a task</button>
          </section>

          <section className="stats-grid" aria-label="Task summary">
            <div className="stat-card stat-card-highlight">
              <div className="stat-icon mint-icon"><ListTodo size={18} /></div>
              <span className="stat-label">ON YOUR LIST TODAY</span>
              <strong className="stat-number">{activeToday.length.toString().padStart(2, '0')}</strong>
              <span className="stat-caption">{activeToday.length === 1 ? 'thing to do' : 'things to do'}</span>
            </div>
            <div className="stat-card">
              <div className="stat-icon lilac-icon"><Check size={18} /></div>
              <span className="stat-label">ALREADY DONE TODAY</span>
              <strong className="stat-number">{completedToday.length.toString().padStart(2, '0')}</strong>
              <span className="stat-caption">and counting</span>
            </div>
            <div className="stat-card">
              <div className="stat-icon peach-icon"><FolderKanban size={18} /></div>
              <span className="stat-label">IN YOUR WORKSPACE</span>
              <strong className="stat-number">{projects.length.toString().padStart(2, '0')}</strong>
              <span className="stat-caption">{projects.length === 1 ? 'project' : 'projects'}</span>
            </div>
            <div className="quote-card">
              <div className="quote-top"><Sparkles size={16} /> A THOUGHT FOR TODAY</div>
              <p>Every small step moves your day forward.</p>
              <span>A gentle reminder</span>
            </div>
          </section>

          <section className="task-section">
            <div className="section-heading">
              <div>
                <h2>{projectFilter ? `${projectFilter} tasks` : page === 'today' ? "Today's tasks" : `${currentPage.title} tasks`} <span className="task-count">{visibleTasks.length}</span></h2>
                <p>{page === 'today' ? 'One thing at a time.' : 'Keep your next steps in sight.'}</p>
              </div>
              <div className="list-tools">
                <label className="search-field">
                  <Search size={16} />
                  <input aria-label="Search tasks" placeholder="Search tasks..." value={query} onChange={(event) => setQuery(event.target.value)} />
                  {query && <button className="clear-search" aria-label="Clear search" onClick={() => setQuery('')}><X size={14} /></button>}
                </label>
                <button className="tool-button" title="Toggle task order" aria-label="Toggle task order" onClick={() => setSortDescending((value) => !value)}><ArrowDownWideNarrow size={16} /><span>{sortDescending ? 'Latest' : 'Earliest'}</span></button>
              </div>
            </div>

            {page !== 'completed' && (
              <div className="filter-row" role="group" aria-label="Filter tasks by status">
                {([
                  ['all', 'All tasks'],
                  ['todo', 'To do'],
                  ['in-progress', 'In progress'],
                  ['done', 'Done'],
                ] as const).map(([value, label]) => (
                  <button key={value} className={`filter-tab ${statusFilter === value ? 'selected' : ''}`} onClick={() => setStatusFilter(value)}>
                    {label}{value === 'all' && <span className="filter-count">{tasks.length}</span>}
                  </button>
                ))}
              </div>
            )}

            {error && <div className="error-banner" role="alert"><span>{error}</span><button aria-label="Dismiss error" onClick={() => setError('')}><X size={16} /></button></div>}

            <div className="task-list">
              {loading ? (
                <div className="loading-state"><span className="spinner" />Getting your tasks ready...</div>
              ) : visibleTasks.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-state-icon"><CheckCheck size={24} /></div>
                  <h3>{query ? 'No matching tasks' : page === 'completed' ? 'Nothing completed just yet' : 'All clear for now'}</h3>
                  <p>{query ? 'Try another search, or clear the search box.' : 'Add a task whenever something comes to mind.'}</p>
                  {!query && page !== 'completed' && <button className="empty-add-button" onClick={() => setDialogTask(null)}><Plus size={16} /> Create a task</button>}
                </div>
              ) : visibleTasks.map((task) => (
                <TaskRow key={task.id} task={task} onToggle={() => void toggleTask(task)} onEdit={() => setDialogTask(task)} onDelete={() => void deleteTask(task)} />
              ))}
            </div>
            {!loading && visibleTasks.length > 0 && (
              <button className="add-another" onClick={() => setDialogTask(null)}><Plus size={16} /> Add another task</button>
            )}
          </section>
          <footer className="page-footer"><span>Made for your next little win.</span><span><Clock3 size={14} /> One step at a time</span></footer>
        </div>
      </main>

      {dialogTask !== undefined && <TaskDialog key={dialogTask?.id ?? 'new'} task={dialogTask} projects={projects} saving={saving} onClose={() => setDialogTask(undefined)} onSave={saveTask} />}
    </div>
  )
}

function NavItem({ active, icon, label, count, onClick }: { active: boolean; icon: ReactNode; label: string; count?: number; onClick: () => void }) {
  return (
    <button className={`nav-item ${active ? 'active' : ''}`} onClick={onClick}>
      {icon}<span>{label}</span>{count !== undefined && <span className="nav-count">{count}</span>}
    </button>
  )
}

function TaskRow({ task, onToggle, onEdit, onDelete }: { task: Task; onToggle: () => void; onEdit: () => void; onDelete: () => void }) {
  const isDone = task.status === 'done'
  return (
    <article className={`task-row ${isDone ? 'is-done' : ''}`}>
      <button className={`task-check ${isDone ? 'checked' : ''}`} aria-label={isDone ? `Mark ${task.title} as not done` : `Complete ${task.title}`} onClick={onToggle}>
        {isDone ? <Check size={14} strokeWidth={3} /> : task.status === 'in-progress' ? <span className="check-progress" /> : <Circle size={19} strokeWidth={1.7} />}
      </button>
      <div className="task-main">
        <button className="task-title" onClick={onEdit}>{task.title}</button>
        {task.description && <p className="task-description">{task.description}</p>}
        <div className="task-metadata">
          <span className={`priority-badge priority-${task.priority}`}><span />{task.priority}</span>
          <span className="metadata-divider" />
          <span className="task-project"><span className={`project-dot dot-${task.project.length % 4}`} />{task.project}</span>
          <span className="metadata-divider" />
          <span className={`due-date ${task.dueDate && task.dueDate < todayString && !isDone ? 'overdue' : ''}`}><CalendarDays size={13} />{formatDueDate(task.dueDate)}</span>
          {task.status === 'in-progress' && <span className="status-label"><span />In progress</span>}
        </div>
      </div>
      <div className="task-actions">
        <button className="icon-button row-action" aria-label={`Edit ${task.title}`} onClick={onEdit}><SquarePen size={15} /></button>
        <button className="icon-button row-action delete-action" aria-label={`Delete ${task.title}`} onClick={onDelete}><Trash2 size={15} /></button>
        <ArrowUpRight className="row-arrow" size={16} />
      </div>
    </article>
  )
}

function TaskDialog({ task, projects, saving, onClose, onSave }: {
  task: Task | null
  projects: string[]
  saving: boolean
  onClose: () => void
  onSave: (input: TaskInput) => Promise<void>
}) {
  const [title, setTitle] = useState(task?.title ?? '')
  const [description, setDescription] = useState(task?.description ?? '')
  const [project, setProject] = useState(task?.project ?? projects[0] ?? 'Personal')
  const [priority, setPriority] = useState<Priority>(task?.priority ?? 'medium')
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? 'todo')
  const [dueDate, setDueDate] = useState(task?.dueDate ?? '')
  const [customProject, setCustomProject] = useState(false)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void onSave({ title: title.trim(), description: description.trim(), project: project.trim(), priority, status, dueDate: dueDate || null })
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose() }}>
      <section className="task-dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
        <div className="dialog-heading">
          <div className="dialog-heading-icon"><Sparkles size={18} /></div>
          <div><h2 id="dialog-title">{task ? 'Edit your task' : 'Something on your mind?'}</h2><p>{task ? 'A little tweak is all it takes.' : 'Get it out of your head and onto your list.'}</p></div>
          <button className="icon-button dialog-close" onClick={onClose} aria-label="Close dialog"><X size={19} /></button>
        </div>
        <form className="task-form" onSubmit={submit}>
          <label className="form-label" htmlFor="task-title">Task name</label>
          <input id="task-title" className="form-input title-input" autoFocus maxLength={120} required placeholder="e.g. Plan the week ahead" value={title} onChange={(event) => setTitle(event.target.value)} />
          <label className="form-label" htmlFor="task-description">A few details <span className="optional-label">OPTIONAL</span></label>
          <textarea id="task-description" className="form-input description-input" maxLength={500} placeholder="Add a note to future you..." value={description} onChange={(event) => setDescription(event.target.value)} />
          <div className="form-grid">
            <div>
              <label className="form-label" htmlFor="task-project">Project</label>
              {customProject ? (
                <input id="task-project" autoFocus required maxLength={40} className="form-input select-input" value={project} onChange={(event) => setProject(event.target.value)} placeholder="Project name" />
              ) : (
                <div className="select-wrap"><select id="task-project" className="form-input select-input" value={project} onChange={(event) => { if (event.target.value === '__new__') { setProject(''); setCustomProject(true) } else setProject(event.target.value) }}>{projects.map((name) => <option key={name}>{name}</option>)}<option value="__new__">+ New project</option></select><ChevronDown size={15} /></div>
              )}
            </div>
            <div>
              <label className="form-label" htmlFor="task-priority">Priority</label>
              <div className="select-wrap"><select id="task-priority" className="form-input select-input" value={priority} onChange={(event) => setPriority(event.target.value as Priority)}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select><ChevronDown size={15} /></div>
            </div>
            <div>
              <label className="form-label" htmlFor="task-due">Due date</label>
              <input id="task-due" type="date" className="form-input date-input" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
            </div>
            <div>
              <label className="form-label" htmlFor="task-status">Status</label>
              <div className="select-wrap"><select id="task-status" className="form-input select-input" value={status} onChange={(event) => setStatus(event.target.value as TaskStatus)}><option value="todo">To do</option><option value="in-progress">In progress</option><option value="done">Done</option></select><ChevronDown size={15} /></div>
            </div>
          </div>
          <div className="dialog-footer">
            <span className="keyboard-hint">Make it happen, one step at a time.</span>
            <button type="button" className="cancel-button" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="primary-button save-button" disabled={saving || !title.trim()}>{saving ? 'Saving...' : task ? 'Save changes' : <><Plus size={16} /> Add task</>}</button>
          </div>
        </form>
      </section>
    </div>
  )
}

export default App
