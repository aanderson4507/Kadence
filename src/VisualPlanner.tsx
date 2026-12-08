import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import "./VisualPlanner.css";
import type {
  EditScope,
  GoalSizeLabel,
  PlannerCategory,
  PlannerEvent,
  PlannerEventInput,
  PlannerStatus,
  PlannerTaskType,
  RepeatFrequency,
  Task,
} from "./api";
import { errorMessage } from "./http";
import { HOUR_HEIGHT, hourLabel, initialScrollHour, layoutDay } from "./plannerLayout";
import { applyPriorityFilter, filterLabel, parseSavedFilter, togglePriority as toggleLevel } from "./priorityFilter";
import QuickSetup, { type QuickTask } from "./QuickSetup";
import { PRIORITY_LEVELS, showPriorities, type Priority } from "./taskPriority";

export type { PlannerEvent };
type PlannerView = "Week" | "Day";
type PlannerScreen = "planner" | "add" | "edit" | "quick";

type PlannerDraft = Omit<PlannerEventInput, "repeat"> & {
  repeatFrequency: RepeatFrequency | "";
  repeatCount: number;
};

const plannerCategories: PlannerCategory[] = ["Personal", "Focus", "Wellbeing", "Work"];
const plannerStatuses: PlannerStatus[] = ["Not started", "In progress", "Done"];
const taskTypes: PlannerTaskType[] = ["Project", "Task", "Habit"];
const goalSizes: GoalSizeLabel[] = ["Small", "Medium", "Big"];
const reminderLevels = [0, 1, 2, 3, 4, 6];
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const weekdayNames = ["Sun", "Mon", "Tues", "Wed", "Thurs", "Fri", "Sat"];
const PRIORITY_FILTER_KEY = "kadence-planner-priorities";

function addDays(date: Date, amount: number) {
  const nextDate = new Date(date);
  nextDate.setDate(nextDate.getDate() + amount);
  return nextDate;
}

function toDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function dateFromKey(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function getMonday(date: Date) {
  const day = date.getDay();
  return addDays(date, day === 0 ? -6 : 1 - day);
}

function formatShortDate(date: Date) {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(date);
}

function formatWeekRange(start: Date) {
  const end = addDays(start, 6);
  const startMonth = new Intl.DateTimeFormat("en-US", { month: "short" }).format(start);
  const endMonth = new Intl.DateTimeFormat("en-US", { month: "short" }).format(end);
  if (startMonth === endMonth) return `${startMonth} ${start.getDate()} – ${endMonth} ${end.getDate()}`;
  return `${formatShortDate(start)} – ${formatShortDate(end)}`;
}

function formatHour(hour: number) {
  const normalizedHour = hour % 24;
  return { clockHour: normalizedHour % 12 || 12, period: normalizedHour < 12 ? "AM" : "PM" };
}

function formatTime(hour: number) {
  const { clockHour, period } = formatHour(hour);
  return `${clockHour}:00 ${period}`;
}

function formatTimeRange(startHour: number, duration: number) {
  const start = formatHour(startHour);
  const end = formatHour(startHour + duration);
  if (start.period === end.period) return `${start.clockHour}:00–${end.clockHour}:00 ${end.period}`;
  return `${start.clockHour}:00 ${start.period}–${end.clockHour}:00 ${end.period}`;
}

function formatEventDate(event: PlannerEvent) {
  const date = dateFromKey(event.date);
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long" }).format(date);
  return `${weekday}, ${formatShortDate(date)}  ·  ${formatTimeRange(event.startHour, event.duration)}`;
}

function formatDuration(duration: number) {
  return `${duration} ${duration === 1 ? "hour" : "hours"}`;
}

function reminderLabel(count: number | null) {
  if (count === null) return "Default (1 hour before)";
  return count === 0 ? "No reminders" : `${count} ${count === 1 ? "reminder" : "reminders"} that day`;
}

function categoryClass(category: PlannerCategory) {
  return category.toLowerCase();
}

function createEmptyDraft(date: string): PlannerDraft {
  return {
    title: "",
    category: "Work",
    date,
    startHour: 12,
    duration: 1,
    description: "",
    status: "Not started",
    priority: "None",
    taskType: "Project",
    goalSize: "Medium",
    linkedEventId: null,
    notes: "",
    remindersPerDay: null,
    repeatFrequency: "",
    repeatCount: 4,
  };
}

function loadPriorityFilter(): Priority[] {
  try {
    return parseSavedFilter(window.localStorage.getItem(PRIORITY_FILTER_KEY));
  } catch {
    return parseSavedFilter(null); // storage unavailable: show everything
  }
}

type VisualPlannerProps = {
  events: PlannerEvent[];
  /** Used to describe study sessions generated from exams. */
  tasks: Task[];
  onCreate: (input: PlannerEventInput) => Promise<PlannerEvent[]>;
  onCreateMany: (inputs: Partial<PlannerEventInput>[]) => Promise<PlannerEvent[]>;
  onUpdate: (eventId: string, changes: Partial<PlannerEventInput>, scope?: EditScope) => Promise<PlannerEvent>;
  onDelete: (eventId: string, scope?: "one" | "series") => Promise<void>;
  quickSetupRequest?: number;
  focusEventId: { id: string; nonce: number } | null;
};

function VisualPlanner({
  events,
  tasks,
  onCreate,
  onCreateMany,
  onUpdate,
  onDelete,
  quickSetupRequest = 0,
  focusEventId,
}: VisualPlannerProps) {
  const [weekStart, setWeekStart] = useState(() => getMonday(new Date()));
  const [view, setView] = useState<PlannerView>("Week");
  const [focusedDate, setFocusedDate] = useState(() => toDateKey(new Date()));
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const calendarScrollRef = useRef<HTMLDivElement>(null);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [priorityMenuOpen, setPriorityMenuOpen] = useState(false);
  const [visiblePriorities, setVisiblePriorities] = useState<Priority[]>(loadPriorityFilter);
  const [screen, setScreen] = useState<PlannerScreen>("planner");
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [draft, setDraft] = useState<PlannerDraft>(() => createEmptyDraft(toDateKey(new Date())));
  const [deleteConfirmationOpen, setDeleteConfirmationOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  /** For repeating events: edit only this one, or this and later repeats (issue #13). */
  const [editScope, setEditScope] = useState<EditScope>("series");
  const [saveMessage, setSaveMessage] = useState("");
  const [formError, setFormError] = useState("");
  const priorityMenuRef = useRef<HTMLDivElement>(null);

  const examsById = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);
  const studyFor = (event: PlannerEvent) => {
    if (!event.sourceTaskId) return null;
    const exam = examsById.get(event.sourceTaskId);
    return { examTitle: exam?.title ?? event.title.replace(/^Study: /, ""), examDate: exam?.dueDate ?? null };
  };
  const ownEvents = events.filter((event) => !event.sourceTaskId);

  useEffect(() => {
    if (quickSetupRequest > 0) setScreen("quick");
  }, [quickSetupRequest]);

  // Opening an event from a notification jumps to it.
  useEffect(() => {
    if (!focusEventId) return;
    const event = events.find((item) => item.id === focusEventId.id);
    if (!event) return;
    setScreen("planner");
    revealEvent(event);
    // Only when a new focus request arrives, not on every planner change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusEventId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PRIORITY_FILTER_KEY, JSON.stringify(visiblePriorities));
    } catch {
      // Not saved; the filter still works for this visit.
    }
  }, [visiblePriorities]);

  useEffect(() => {
    if (!priorityMenuOpen) return;
    function closeOnOutsideClick(event: PointerEvent) {
      if (!priorityMenuRef.current?.contains(event.target as Node)) setPriorityMenuOpen(false);
    }
    function closeOnEscape(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") setPriorityMenuOpen(false);
    }
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [priorityMenuOpen]);

  const selectedEvent = events.find((event) => event.id === selectedEventId) ?? null;
  const selectedStudy = selectedEvent ? studyFor(selectedEvent) : null;
  const weekDays = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
  const visibleDays = view === "Day" ? [dateFromKey(focusedDate)] : weekDays;
  const visibleDateKeys = new Set(visibleDays.map(toDateKey));
  const allPrioritiesShown = visiblePriorities.length === PRIORITY_LEVELS.length;
  const { shown: visibleEvents, hiddenCount: hiddenByFilter } = applyPriorityFilter(
    events,
    visiblePriorities,
    visibleDateKeys,
  );
  const today = toDateKey(new Date());
  const nextStudyEvent =
    events.filter((event) => event.sourceTaskId && event.date >= today).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.startHour - b.startHour))[0] ?? null;
  const sortedEvents = [...visibleEvents].sort((first, second) => first.startHour - second.startHour);
  const dayViewDate = view === "Day" ? dateFromKey(focusedDate) : null;

  function togglePriority(priority: Priority) {
    setVisiblePriorities((current) => toggleLevel(current, priority));
  }

  async function saveQuickTasks(quickTasks: QuickTask[]) {
    const created = await onCreateMany(
      quickTasks.map((task) => ({
        title: task.title,
        date: task.date,
        startHour: task.startHour,
        duration: task.duration,
        taskType: "Task",
        priority: task.priority,
      })),
    );
    const first = created[0];
    if (first) {
      setWeekStart(getMonday(dateFromKey(first.date)));
      setFocusedDate(first.date);
      setSelectedEventId(first.id);
    }
    // Turn the new tasks' priorities back on in the filter, or they'd be saved but hidden.
    setVisiblePriorities((current) => showPriorities(current, created.map((event) => event.priority)));
    setView("Week");
    setScreen("planner");
    setSaveMessage(`${created.length} ${created.length === 1 ? "task added" : "tasks added"} to your week.`);
  }

  /** Opens Add Task; clicking an empty hour on the grid passes that day and hour. */
  function openNewEventPage(date?: string, startHour?: number) {
    setFormError("");
    setSaveMessage("");
    setEditingEventId(null);
    setDeleteConfirmationOpen(false);
    const defaultDate = view === "Day" || visibleDateKeys.has(focusedDate) ? focusedDate : toDateKey(weekStart);
    const blank = createEmptyDraft(date ?? defaultDate);
    setDraft(startHour === undefined ? blank : { ...blank, startHour });
    setScreen("add");
  }

  // The grid opens at the morning, or earlier when something is planned before then.
  useEffect(() => {
    const scroller = calendarScrollRef.current;
    if (screen !== "planner" || !scroller) return;
    scroller.scrollTop = initialScrollHour(visibleEvents) * HOUR_HEIGHT;
    // Only when the shown week, view or screen changes, not while the student scrolls.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, weekStart, view]);

  // A task selected off-screen (just saved, or opened from a reminder) is scrolled into view.
  useEffect(() => {
    const scroller = calendarScrollRef.current;
    const event = visibleEvents.find((item) => item.id === selectedEventId);
    if (!scroller || !event) return;
    const headingHeight = scroller.querySelector(".planner-days-heading")?.clientHeight ?? 0;
    const top = event.startHour * HOUR_HEIGHT;
    const visibleTop = scroller.scrollTop;
    const visibleBottom = scroller.scrollTop + scroller.clientHeight - headingHeight;
    if (top < visibleTop || top + HOUR_HEIGHT > visibleBottom) {
      scroller.scrollTop = Math.max(0, top - HOUR_HEIGHT);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedEventId, screen]);

  /** Goes to an event and selects it, turning its priority back on if the filter hid it. */
  function revealEvent(event: PlannerEvent) {
    setWeekStart(getMonday(dateFromKey(event.date)));
    setFocusedDate(event.date);
    setSelectedEventId(event.id);
    setVisiblePriorities((current) => showPriorities(current, [event.priority]));
  }

  function showNextStudySession() {
    if (nextStudyEvent) revealEvent(nextStudyEvent);
  }

  function openEditEventPage() {
    if (!selectedEvent || selectedEvent.sourceTaskId) return;
    setFormError("");
    setSaveMessage("");
    setEditingEventId(selectedEvent.id);
    setEditScope("series");
    setDeleteConfirmationOpen(false);
    setDraft({
      title: selectedEvent.title,
      category: selectedEvent.category,
      date: selectedEvent.date,
      startHour: selectedEvent.startHour,
      duration: selectedEvent.duration,
      description: selectedEvent.description,
      status: selectedEvent.status,
      priority: selectedEvent.priority,
      taskType: selectedEvent.taskType,
      goalSize: selectedEvent.goalSize,
      linkedEventId: selectedEvent.linkedEventId,
      notes: selectedEvent.notes,
      remindersPerDay: selectedEvent.remindersPerDay,
      repeatFrequency: "",
      repeatCount: 4,
    });
    setScreen("edit");
  }

  function movePeriod(direction: -1 | 1) {
    if (view === "Day") {
      setFocusedDate(toDateKey(addDays(dateFromKey(focusedDate), direction)));
      setSelectedEventId(null);
      return;
    }
    const nextWeek = addDays(weekStart, direction * 7);
    setWeekStart(nextWeek);
    setFocusedDate(toDateKey(nextWeek));
    setSelectedEventId(null);
  }

  function goToToday() {
    const now = new Date();
    setWeekStart(getMonday(now));
    setFocusedDate(toDateKey(now));
  }

  function selectEvent(event: PlannerEvent) {
    setSelectedEventId(event.id);
    setFocusedDate(event.date);
  }

  async function saveEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = draft.title.trim();
    if (!title) {
      setFormError("Enter a task name.");
      return;
    }
    if (!draft.date || Number.isNaN(dateFromKey(draft.date).getTime())) {
      setFormError("Choose a valid date.");
      return;
    }
    if (
      !Number.isInteger(draft.startHour) ||
      !Number.isInteger(draft.duration) ||
      draft.startHour < 0 ||
      draft.startHour > 23 ||
      draft.duration < 1 ||
      draft.startHour + draft.duration > 24
    ) {
      setFormError("Choose a start time and duration that end by midnight.");
      return;
    }
    const { repeatFrequency, repeatCount, ...fields } = draft;
    const input: PlannerEventInput = {
      ...fields,
      title,
      description: draft.description.trim(),
      notes: draft.notes.trim(),
      repeat: !editingEventId && repeatFrequency ? { frequency: repeatFrequency, count: repeatCount } : null,
    };

    setSaving(true);
    setFormError("");
    try {
      let saved: PlannerEvent;
      let count = 1;
      const appliesToSeries = Boolean(editingEvent?.seriesId) && editScope === "series";
      if (editingEventId) {
        const { repeat: _repeat, ...changes } = input;
        // The date belongs to this occurrence only; the server never copies it to the series.
        saved = await onUpdate(editingEventId, changes, appliesToSeries ? "series" : "one");
      } else {
        const created = await onCreate(input);
        saved = created[0];
        count = created.length;
      }
      setSelectedEventId(saved.id);
      setFocusedDate(saved.date);
      setWeekStart(getMonday(dateFromKey(saved.date)));
      setView("Week");
      setSaveMessage(
        editingEventId
          ? `${title}${appliesToSeries ? " and its later repeats" : ""} updated in your planner and calendar.`
          : count > 1
            ? `${title} added ${count} times in your planner and calendar.`
            : `${title} added in your planner and calendar.`,
      );
      setVisiblePriorities((current) => showPriorities(current, [saved.priority]));
      setScreen("planner");
      setEditingEventId(null);
      setDeleteConfirmationOpen(false);
    } catch (error) {
      // The form stays open with everything typed, so it can be fixed and saved again.
      setFormError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  function cancelTaskForm() {
    setScreen("planner");
    setEditingEventId(null);
    setDeleteConfirmationOpen(false);
    setFormError("");
  }

  async function deleteSelectedEvent(scope: "one" | "series") {
    if (!editingEventId) return;
    setSaving(true);
    setFormError("");
    try {
      await onDelete(editingEventId, scope);
      setSelectedEventId(null);
      setScreen("planner");
      setEditingEventId(null);
      setDeleteConfirmationOpen(false);
      setSaveMessage(scope === "series" ? "Deleted this task and its later repeats." : "Task deleted.");
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  function updateDraft<Key extends keyof PlannerDraft>(key: Key, value: PlannerDraft[Key]) {
    setDraft((currentDraft) => ({ ...currentDraft, [key]: value }));
  }

  const editingEvent = events.find((event) => event.id === editingEventId) ?? null;

  const priorityField = (className: string) => (
    <label className={className}>
      <span>Priority</span>
      <select onChange={(event) => updateDraft("priority", event.target.value as Priority)} value={draft.priority}>
        {PRIORITY_LEVELS.map((priority) => (
          <option key={priority} value={priority}>
            {priority}
          </option>
        ))}
      </select>
    </label>
  );

  const remindersField = (className: string) => (
    <label className={className}>
      <span>Reminders</span>
      <select
        onChange={(event) => updateDraft("remindersPerDay", event.target.value === "" ? null : Number(event.target.value))}
        value={draft.remindersPerDay ?? ""}
      >
        <option value="">{reminderLabel(null)}</option>
        {reminderLevels.map((count) => (
          <option key={count} value={count}>
            {reminderLabel(count)}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <section
      aria-label="Visual planner"
      className={`visual-planner${screen !== "planner" ? " visual-planner--form" : ""}${screen === "edit" ? " visual-planner--edit" : ""}`}
    >
      {screen === "quick" ? (
        <QuickSetup key={quickSetupRequest} onCancel={cancelTaskForm} onSave={saveQuickTasks} />
      ) : screen === "planner" ? (
        <>
          <header className="planner-header">
            <div className="planner-header__intro">
              <div className="planner-header__title">
                <img alt="" src="/assets/planner-calendar.svg" />
                <h1>Weekly planner</h1>
              </div>
              <p>A little structure. A little room to breathe.</p>
            </div>
            <button className="planner-add-button" onClick={() => openNewEventPage()} type="button">
              <img alt="" src="/assets/planner-add.svg" />
              <span>Add a new task</span>
            </button>
          </header>

          <section aria-label="Information about Task" className="planner-task-info">
            <p className="planner-save-message" role="status">
              {saveMessage}
            </p>
            <div className="planner-task-info__heading">
              <h2>
                <img alt="" src="/assets/planner-info.svg" />
                Information about Task
              </h2>
              <p>Select a task in your week to see its details</p>
            </div>
            {selectedEvent ? (
              <div className="planner-task-info__content">
                <div className="planner-task-info__summary">
                  <span className={`planner-category-dot planner-category-dot--${categoryClass(selectedEvent.category)}`} />
                  <span
                    className={`planner-task-info__category planner-task-info__category--${categoryClass(selectedEvent.category)}`}
                  >
                    {selectedEvent.category}
                  </span>
                  <h3>{selectedEvent.title}</h3>
                </div>
                <ul className="planner-task-info__details">
                  <li>{selectedEvent.description || "No description added."}</li>
                  <li>{formatEventDate(selectedEvent)}</li>
                  <li>
                    {selectedEvent.priority} priority · {reminderLabel(selectedEvent.remindersPerDay)}
                    {selectedEvent.seriesId ? " · repeats" : ""}
                  </li>
                  <li>
                    {selectedStudy
                      ? `Scheduled automatically before ${selectedStudy.examTitle}. Change study times in Settings → Exam study sessions.`
                      : `${selectedEvent.status} · ${selectedEvent.status === "Done" ? "Nice work getting this done." : "Make space for focused work"}`}
                  </li>
                </ul>
                {!selectedStudy && (
                  <button
                    aria-label={`Edit ${selectedEvent.title}`}
                    className="planner-edit-button"
                    onClick={openEditEventPage}
                    type="button"
                  >
                    <img alt="" src="/assets/planner-edit.svg" />
                  </button>
                )}
              </div>
            ) : (
              <p className="planner-task-info__empty">Choose a task in your week to see its details.</p>
            )}
          </section>

          <section aria-label="Weekly calendar" className="planner-calendar">
            <div className="planner-calendar__toolbar">
              <div className="planner-week-navigation">
                <button
                  aria-label={view === "Week" ? "Previous week" : "Previous day"}
                  className="planner-nav-button"
                  onClick={() => movePeriod(-1)}
                  type="button"
                >
                  <img alt="" src="/assets/planner-chevron-left.svg" />
                </button>
                <h2>{dayViewDate ? formatShortDate(dayViewDate) : formatWeekRange(weekStart)}</h2>
                <button
                  aria-label={view === "Week" ? "Next week" : "Next day"}
                  className="planner-nav-button"
                  onClick={() => movePeriod(1)}
                  type="button"
                >
                  <img alt="" src="/assets/planner-chevron-right.svg" />
                </button>
                <button className="planner-study-jump" onClick={goToToday} type="button">
                  Today
                </button>
              </div>
              <div className="planner-calendar__tools">
                {nextStudyEvent && (
                  <button className="planner-study-jump" onClick={showNextStudySession} type="button">
                    Next study session
                  </button>
                )}
                <span>
                  {visibleEvents.length} {visibleEvents.length === 1 ? "task" : "tasks"} this {view.toLowerCase()}
                  {hiddenByFilter > 0 && ` · ${hiddenByFilter} hidden by filter`}
                </span>
                <div className="planner-view-picker" ref={priorityMenuRef}>
                  <button
                    aria-expanded={priorityMenuOpen}
                    aria-haspopup="true"
                    className="planner-view-picker__trigger"
                    onClick={() => setPriorityMenuOpen((isOpen) => !isOpen)}
                    type="button"
                  >
                    <img alt="" src="/assets/priority-dropdown-flag.svg" />
                    <span>{filterLabel(visiblePriorities)}</span>
                    <img alt="" className="planner-view-picker__chevron" src="/assets/planner-chevron-down.svg" />
                  </button>
                  {priorityMenuOpen && (
                    <div aria-label="Show priorities" className="planner-view-picker__menu planner-priority-filter" role="group">
                      {PRIORITY_LEVELS.map((priority) => (
                        <label className="planner-priority-filter__option" key={priority}>
                          <input
                            checked={visiblePriorities.includes(priority)}
                            onChange={() => togglePriority(priority)}
                            type="checkbox"
                          />
                          {priority}
                        </label>
                      ))}
                      <button
                        className="planner-view-picker__option"
                        onClick={() => setVisiblePriorities(allPrioritiesShown ? [] : [...PRIORITY_LEVELS])}
                        type="button"
                      >
                        {allPrioritiesShown ? "Clear all" : "Show all"}
                      </button>
                    </div>
                  )}
                </div>
                <div className="planner-view-picker">
                  <button
                    aria-expanded={viewMenuOpen}
                    aria-haspopup="listbox"
                    className="planner-view-picker__trigger"
                    onClick={() => setViewMenuOpen((isOpen) => !isOpen)}
                    type="button"
                  >
                    <img alt="" src="/assets/planner-columns.svg" />
                    <span>{view}</span>
                    <img alt="" className="planner-view-picker__chevron" src="/assets/planner-chevron-down.svg" />
                  </button>
                  {viewMenuOpen && (
                    <div aria-label="Calendar view" className="planner-view-picker__menu" role="listbox">
                      {(["Week", "Day"] as PlannerView[]).map((option) => (
                        <button
                          aria-selected={view === option}
                          className="planner-view-picker__option"
                          key={option}
                          onClick={() => {
                            setView(option);
                            setViewMenuOpen(false);
                          }}
                          role="option"
                          type="button"
                        >
                          {option}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div aria-label={`${view} schedule`} className="planner-calendar__scroll" ref={calendarScrollRef}>
              <div
                className="planner-calendar__grid"
                style={{ "--planner-day-count": visibleDays.length, "--planner-hour-height": `${HOUR_HEIGHT}px` } as CSSProperties}
              >
                <div className="planner-days-heading">
                  <div className="planner-time-heading">Time</div>
                  {visibleDays.map((date) => {
                    const dateKey = toDateKey(date);
                    return (
                      <button
                        aria-current={focusedDate === dateKey ? "date" : undefined}
                        className={`planner-day-heading${focusedDate === dateKey ? " planner-day-heading--active" : ""}`}
                        key={dateKey}
                        onClick={() => {
                          setFocusedDate(dateKey);
                          if (selectedEvent?.date !== dateKey) setSelectedEventId(null);
                        }}
                        type="button"
                      >
                        <span>{weekdayNames[date.getDay()]}</span>
                        <strong>{date.getDate()}</strong>
                      </button>
                    );
                  })}
                </div>

                <div className="planner-schedule">
                  <div aria-hidden="true" className="planner-time-column">
                    {HOURS.map((hour) => (
                      <span key={hour}>{hour === 0 ? "" : hourLabel(hour)}</span>
                    ))}
                  </div>
                  {visibleDays.map((date) => {
                    const dateKey = toDateKey(date);
                    const dayEvents = sortedEvents.filter((event) => event.date === dateKey);
                    return (
                      <div
                        aria-label={`${date.toLocaleDateString("en-US", { weekday: "long" })}, ${formatShortDate(date)}`}
                        className="planner-day-column"
                        key={dateKey}
                      >
                        {/* Empty hours: click to add a task at that time. Out of the tab order; the
                            "Add a new task" button is the keyboard route. */}
                        {HOURS.map((hour) => (
                          <button
                            aria-label={`Add a task on ${formatShortDate(date)} at ${hourLabel(hour)}`}
                            className="planner-slot"
                            key={hour}
                            onClick={() => openNewEventPage(dateKey, hour)}
                            style={{ "--planner-slot-hour": hour } as CSSProperties}
                            tabIndex={-1}
                            type="button"
                          />
                        ))}
                        {layoutDay(dayEvents).map(({ item: event, column, columns }) => (
                          <button
                            aria-pressed={selectedEventId === event.id}
                            className={`planner-event planner-event--${categoryClass(event.category)}${event.sourceTaskId ? " planner-event--study" : ""}${selectedEventId === event.id ? " planner-event--selected" : ""}${event.duration <= 1 ? " planner-event--short" : ""}`}
                            key={event.id}
                            onClick={() => selectEvent(event)}
                            style={
                              {
                                "--planner-event-start": event.startHour,
                                "--planner-event-length": Math.min(event.duration, 24 - event.startHour),
                                "--planner-event-column": column,
                                "--planner-event-columns": columns,
                              } as CSSProperties
                            }
                            title={`${event.title} · ${hourLabel(event.startHour)} · ${event.priority} priority`}
                            type="button"
                          >
                            <span className="planner-event__accent" />
                            <span className="planner-event__title">{event.title}</span>
                            <span className="planner-event__duration">{formatDuration(event.duration)}</span>
                          </button>
                        ))}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <footer className="planner-legend">
              <div className="planner-legend__categories">
                {plannerCategories.map((category) => (
                  <span className="planner-legend__category" key={category}>
                    <i className={`planner-category-dot planner-category-dot--${categoryClass(category)}`} />
                    {category}
                  </span>
                ))}
              </div>
              <span>Your week, at a glance.</span>
            </footer>
          </section>
        </>
      ) : screen === "add" ? (
        <div className="planner-create-page">
          <button className="planner-back-link" onClick={cancelTaskForm} type="button">
            <span aria-hidden="true">←</span> Weekly planner
          </button>
          <div className="planner-create-page__body">
            <form
              aria-labelledby="planner-create-title"
              className="planner-create-card"
              onSubmit={(event) => void saveEvent(event)}
            >
              <header className="planner-create-card__heading">
                <div className="planner-create-card__identity">
                  <span aria-hidden="true">+</span>
                  <h1 id="planner-create-title">Add Task</h1>
                </div>
                <p>A little structure. A little room to breathe.</p>
              </header>
              {formError && (
                <p className="planner-form-error" role="alert">
                  {formError}
                </p>
              )}
              <div className="planner-create-card__fields">
                <label className="planner-create-field planner-create-field--row">
                  <span>Name</span>
                  <input
                    autoFocus
                    maxLength={200}
                    onChange={(event) => updateDraft("title", event.target.value)}
                    placeholder="AI project"
                    required
                    value={draft.title}
                  />
                </label>
                <label className="planner-create-field planner-create-field--row">
                  <span>Date</span>
                  <input onChange={(event) => updateDraft("date", event.target.value)} required type="date" value={draft.date} />
                </label>
                <label className="planner-create-field planner-create-field--row">
                  <span>Start time</span>
                  <select
                    onChange={(event) => {
                      const startHour = Number(event.target.value);
                      setDraft((current) => ({ ...current, startHour, duration: Math.min(current.duration, 24 - startHour) }));
                    }}
                    value={draft.startHour}
                  >
                    {Array.from({ length: 24 }, (_, hour) => (
                      <option key={hour} value={hour}>
                        {formatTime(hour)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="planner-create-field planner-create-field--row">
                  <span>Duration</span>
                  <select onChange={(event) => updateDraft("duration", Number(event.target.value))} value={draft.duration}>
                    {Array.from({ length: 24 - draft.startHour }, (_, index) => index + 1).map((hours) => (
                      <option key={hours} value={hours}>
                        {formatDuration(hours)}
                      </option>
                    ))}
                  </select>
                </label>
                {priorityField("planner-create-field planner-create-field--row")}
                <fieldset className="planner-create-field planner-create-field--stacked">
                  <legend>Category</legend>
                  <div className="planner-category-chips">
                    {plannerCategories.map((category) => (
                      <button
                        aria-pressed={draft.category === category}
                        className={`planner-category-chip planner-category-chip--${categoryClass(category)}${draft.category === category ? " is-selected" : ""}`}
                        key={category}
                        onClick={() => updateDraft("category", category)}
                        type="button"
                      >
                        <i className={`planner-category-dot planner-category-dot--${categoryClass(category)}`} />
                        {category}
                        {draft.category === category && <span aria-hidden="true">✓</span>}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <label className="planner-create-field planner-create-field--row">
                  <span>Description</span>
                  <textarea
                    onChange={(event) => updateDraft("description", event.target.value)}
                    placeholder="What would you like to do?"
                    rows={3}
                    value={draft.description}
                  />
                </label>
                <label className="planner-create-field planner-create-field--row">
                  <span>Status</span>
                  <select onChange={(event) => updateDraft("status", event.target.value as PlannerStatus)} value={draft.status}>
                    {plannerStatuses.map((status) => (
                      <option key={status} value={status}>
                        {status}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="planner-create-field planner-create-field--row">
                  <span>Task Type</span>
                  <select
                    onChange={(event) => updateDraft("taskType", event.target.value as PlannerTaskType)}
                    value={draft.taskType}
                  >
                    {taskTypes.map((taskType) => (
                      <option key={taskType} value={taskType}>
                        {taskType}
                      </option>
                    ))}
                  </select>
                </label>
                {remindersField("planner-create-field planner-create-field--row")}
                <label className="planner-create-field planner-create-field--row">
                  <span>Repeat</span>
                  <span className="planner-repeat">
                    <select
                      onChange={(event) => updateDraft("repeatFrequency", event.target.value as RepeatFrequency | "")}
                      value={draft.repeatFrequency}
                    >
                      <option value="">Doesn&apos;t repeat</option>
                      <option value="DAILY">Every day</option>
                      <option value="WEEKLY">Every week</option>
                      <option value="MONTHLY">Every month</option>
                    </select>
                    {draft.repeatFrequency && (
                      <>
                        <input
                          aria-label="Number of times"
                          max={60}
                          min={2}
                          onChange={(event) =>
                            updateDraft("repeatCount", Math.max(2, Math.min(60, Number(event.target.value) || 2)))
                          }
                          type="number"
                          value={draft.repeatCount}
                        />
                        <span>times</span>
                      </>
                    )}
                  </span>
                </label>
                <fieldset className="planner-create-field planner-create-field--stacked">
                  <legend>Goal Size</legend>
                  <div className="planner-segmented-control">
                    {goalSizes.map((goalSize) => (
                      <button
                        aria-pressed={draft.goalSize === goalSize}
                        className={draft.goalSize === goalSize ? "is-selected" : ""}
                        key={goalSize}
                        onClick={() => updateDraft("goalSize", goalSize)}
                        type="button"
                      >
                        {goalSize}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <fieldset className="planner-create-field planner-create-field--stacked">
                  <legend>Connection</legend>
                  <div className="planner-segmented-control">
                    <button
                      aria-pressed={draft.linkedEventId !== null}
                      className={draft.linkedEventId !== null ? "is-selected" : ""}
                      disabled={ownEvents.length === 0}
                      onClick={() =>
                        updateDraft(
                          "linkedEventId",
                          draft.linkedEventId ??
                            (selectedEvent && !selectedEvent.sourceTaskId ? selectedEvent.id : ownEvents[0]?.id ?? null),
                        )
                      }
                      type="button"
                    >
                      Connect to:
                    </button>
                    <button
                      aria-pressed={draft.linkedEventId === null}
                      className={draft.linkedEventId === null ? "is-selected" : ""}
                      onClick={() => updateDraft("linkedEventId", null)}
                      type="button"
                    >
                      No connection
                    </button>
                  </div>
                </fieldset>
                {draft.linkedEventId !== null && (
                  <label className="planner-create-field planner-create-field--row">
                    <span>Linked Task</span>
                    <select
                      onChange={(event) => updateDraft("linkedEventId", event.target.value || null)}
                      value={draft.linkedEventId ?? ""}
                    >
                      {ownEvents.map((plannerEvent) => (
                        <option key={plannerEvent.id} value={plannerEvent.id}>
                          {plannerEvent.title} · {formatShortDate(dateFromKey(plannerEvent.date))}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              <footer className="planner-create-card__actions">
                <button className="planner-create-card__cancel" disabled={saving} onClick={cancelTaskForm} type="button">
                  Cancel
                </button>
                <button aria-busy={saving} className="planner-create-card__submit" disabled={saving} type="submit">
                  <img alt="" src="/assets/planner-add.svg" /> {saving ? "Saving…" : "Add task"}
                </button>
              </footer>
            </form>
          </div>
        </div>
      ) : (
        <form className="planner-edit-page" onSubmit={(event) => void saveEvent(event)}>
          {formError && (
            <p className="planner-form-error" role="alert">
              {formError}
            </p>
          )}
          <header className="planner-edit-page__header">
            <div>
              <h1>
                <img alt="" src="/assets/planner-edit.svg" /> Edit Task
              </h1>
              <p>Make changes and save when you&apos;re ready.</p>
            </div>
            <div className="planner-edit-page__top-actions">
              <button className="planner-edit-page__cancel" disabled={saving} onClick={cancelTaskForm} type="button">
                × Cancel
              </button>
              <button className="planner-edit-page__save" disabled={saving} type="submit">
                {saving ? "Saving…" : "✓ Save changes"}
              </button>
            </div>
          </header>
          <div className="planner-edit-page__details">
            <section className="planner-edit-page__left">
              <label className="planner-edit-field">
                <span>Task Title</span>
                <input
                  autoFocus
                  maxLength={200}
                  onChange={(event) => updateDraft("title", event.target.value)}
                  required
                  value={draft.title}
                />
              </label>
              <div className="planner-edit-field">
                <label htmlFor="planner-edit-category">Category</label>
                <select
                  id="planner-edit-category"
                  onChange={(event) => updateDraft("category", event.target.value as PlannerCategory)}
                  value={draft.category}
                >
                  {plannerCategories.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
                <div className="planner-category-chips">
                  {plannerCategories.map((category) => (
                    <button
                      aria-pressed={draft.category === category}
                      className={`planner-category-chip planner-category-chip--${categoryClass(category)}${draft.category === category ? " is-selected" : ""}`}
                      key={category}
                      onClick={() => updateDraft("category", category)}
                      type="button"
                    >
                      <i className={`planner-category-dot planner-category-dot--${categoryClass(category)}`} />
                      {category}
                      {draft.category === category && <span aria-hidden="true">✓</span>}
                    </button>
                  ))}
                </div>
              </div>
              <fieldset className="planner-edit-field">
                <legend>Status</legend>
                <div className="planner-status-chips">
                  {plannerStatuses.map((status) => (
                    <button
                      aria-pressed={draft.status === status}
                      className={draft.status === status ? "is-selected" : ""}
                      key={status}
                      onClick={() => updateDraft("status", status)}
                      type="button"
                    >
                      <span aria-hidden="true">{status === "Done" ? "✓" : status === "In progress" ? "◌" : "○"}</span>
                      {status}
                    </button>
                  ))}
                </div>
              </fieldset>
              {priorityField("planner-edit-field")}
              {remindersField("planner-edit-field")}
            </section>

            <section className="planner-edit-page__right">
              <label className="planner-edit-field">
                <span>Date</span>
                <input onChange={(event) => updateDraft("date", event.target.value)} required type="date" value={draft.date} />
              </label>
              <div className="planner-edit-field">
                <span>Time</span>
                <div className="planner-edit-time">
                  <label>
                    <span className="visually-hidden">Start time</span>
                    <select
                      onChange={(event) => {
                        const startHour = Number(event.target.value);
                        setDraft((current) => ({ ...current, startHour, duration: Math.min(current.duration, 24 - startHour) }));
                      }}
                      value={draft.startHour}
                    >
                      {Array.from({ length: 24 }, (_, hour) => (
                        <option key={hour} value={hour}>
                          {formatTime(hour)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <span>to</span>
                  <label>
                    <span className="visually-hidden">End time</span>
                    <select
                      onChange={(event) => updateDraft("duration", Number(event.target.value) - draft.startHour)}
                      value={draft.startHour + draft.duration}
                    >
                      {Array.from({ length: 24 - draft.startHour }, (_, index) => draft.startHour + index + 1).map((endHour) => (
                        <option key={endHour} value={endHour}>
                          {endHour === 24 ? "12:00 AM" : formatTime(endHour)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <small>Duration: {formatDuration(draft.duration)}</small>
              </div>
              <div className="planner-edit-field">
                <span>Week context</span>
                <div className="planner-week-context">
                  {Array.from({ length: 7 }, (_, index) => {
                    const date = addDays(getMonday(dateFromKey(draft.date)), index);
                    const isSelected = toDateKey(date) === draft.date;
                    return (
                      <div className="planner-week-context__day" key={toDateKey(date)}>
                        <span>{new Intl.DateTimeFormat("en-US", { weekday: "short" }).format(date).replace(".", "")}</span>
                        <span className={isSelected ? "is-selected" : ""}>{date.getDate()}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          </div>

          <div className="planner-edit-page__notes">
            <label className="planner-edit-field">
              <span>Description</span>
              <textarea onChange={(event) => updateDraft("description", event.target.value)} value={draft.description} />
            </label>
            <label className="planner-edit-field">
              <span>Additional Notes</span>
              <textarea onChange={(event) => updateDraft("notes", event.target.value)} value={draft.notes} />
            </label>
          </div>

          {editingEvent?.seriesId && (
            <fieldset className="planner-edit-field planner-series-scope">
              <legend>This task repeats. Apply changes to</legend>
              {(
                [
                  ["series", "This and later repeats"],
                  ["one", "Only this one"],
                ] as const
              ).map(([value, label]) => (
                <label key={value}>
                  <input
                    checked={editScope === value}
                    name="planner-series-scope"
                    onChange={() => setEditScope(value)}
                    type="radio"
                  />
                  {label}
                </label>
              ))}
            </fieldset>
          )}

          <footer className="planner-edit-page__footer">
            <span className={`planner-category-chip planner-category-chip--${categoryClass(draft.category)}`}>
              <i className={`planner-category-dot planner-category-dot--${categoryClass(draft.category)}`} />
              {draft.category} · {draft.title || "Untitled task"}
            </span>
            <div>
              <button className="planner-edit-page__cancel" disabled={saving} onClick={cancelTaskForm} type="button">
                × Cancel
              </button>
              <button className="planner-edit-page__save" disabled={saving} type="submit">
                {saving ? "Saving…" : "✓ Save changes"}
              </button>
            </div>
          </footer>

          <section aria-label="Danger zone" className="planner-danger-zone">
            <h2>Danger zone</h2>
            {deleteConfirmationOpen ? (
              <div className="planner-danger-zone__confirm" role="alert">
                <p>Delete this task? This can&apos;t be undone.</p>
                <button className="planner-danger-zone__cancel" onClick={() => setDeleteConfirmationOpen(false)} type="button">
                  Keep task
                </button>
                <button
                  className="planner-danger-zone__delete"
                  disabled={saving}
                  onClick={() => void deleteSelectedEvent("one")}
                  type="button"
                >
                  Delete task
                </button>
                {editingEvent?.seriesId && (
                  <button
                    className="planner-danger-zone__delete"
                    disabled={saving}
                    onClick={() => void deleteSelectedEvent("series")}
                    type="button"
                  >
                    Delete this and later repeats
                  </button>
                )}
              </div>
            ) : (
              <button className="planner-danger-zone__button" onClick={() => setDeleteConfirmationOpen(true)} type="button">
                <span aria-hidden="true">⌫</span> Delete this task
              </button>
            )}
          </section>
        </form>
      )}
    </section>
  );
}

export default VisualPlanner;
