import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Filter,
  Plus,
  Upload,
  Download,
  BarChart2,
  Trash2,
  Edit3,
  Database,
} from 'lucide-react';
import { initializeApp } from 'firebase/app';
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  getDocs,
  writeBatch,
} from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'YOUR_API_KEY',
  authDomain: 'YOUR_PROJECT.firebaseapp.com',
  projectId: 'YOUR_PROJECT_ID',
};

let firebaseAppInstance;
function getFirebaseApp() {
  if (!firebaseAppInstance) {
    firebaseAppInstance = initializeApp(firebaseConfig);
  }
  return firebaseAppInstance;
}

const firebaseDb = getFirestore(getFirebaseApp());

const CATEGORY_OPTIONS = [
  'People',
  'Process',
  'Tools',
  'Vendors',
  'Infra',
  'Security',
  'Scope',
  'Timeline',
  'Budget',
  'Quality',
  'Other',
];

const SEVERITY_OPTIONS = ['Low', 'Medium', 'High', 'Critical'];
const IMPACT_OPTIONS = ['Low', 'Medium', 'High'];
const FREQUENCY_OPTIONS = ['Once', 'Recurring', 'Constant'];

const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'is',
  'are',
  'of',
  'to',
  'in',
  'for',
  'with',
  'on',
  'by',
  'as',
  'at',
  'this',
  'that',
  'from',
  'it',
  'be',
  'been',
  'being',
  'which',
  'who',
  'whom',
  'whose',
  'into',
  'over',
  'under',
  'up',
  'down',
  'not',
  'no',
  'yes',
  'you',
  'we',
  'our',
  'your',
  'their',
  'they',
  'them',
  'he',
  'she',
  'it',
  'was',
  'were',
  'had',
]);

function formatDate(ms) {
  const date = new Date(ms);
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function validateLesson(fields) {
  const errors = [];
  const trimmed = {
    challenge: fields.challenge?.trim() || '',
    solution: fields.solution?.trim() || '',
    category: fields.category,
    severity: fields.severity,
    impact: fields.impact,
    frequency: fields.frequency,
    projectName: fields.projectName?.trim() || '',
    contextUrl: fields.contextUrl?.trim() || '',
  };
  if (trimmed.challenge.length < 10) {
    errors.push('Challenge must be at least 10 characters');
  }
  if (trimmed.solution.length < 10) {
    errors.push('Solution must be at least 10 characters');
  }
  if (!CATEGORY_OPTIONS.includes(trimmed.category)) {
    errors.push('Invalid category');
  }
  if (!SEVERITY_OPTIONS.includes(trimmed.severity)) {
    errors.push('Invalid severity');
  }
  if (!IMPACT_OPTIONS.includes(trimmed.impact)) {
    errors.push('Invalid impact');
  }
  if (!FREQUENCY_OPTIONS.includes(trimmed.frequency)) {
    errors.push('Invalid frequency');
  }
  if (trimmed.contextUrl && !/^https?:\/\//i.test(trimmed.contextUrl)) {
    errors.push('Context URL must start with http:// or https://');
  }
  return {
    valid: errors.length === 0,
    errors,
    normalized: {
      challenge: trimmed.challenge,
      solution: trimmed.solution,
      category: trimmed.category,
      severity: trimmed.severity,
      impact: trimmed.impact,
      frequency: trimmed.frequency,
      projectName: trimmed.projectName || undefined,
      contextUrl: trimmed.contextUrl || undefined,
    },
  };
}

function parseTSV(text) {
  const rows = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!rows.length) {
    return [];
  }
  return rows.map((row) => row.split('\t'));
}

function parseCSV(text) {
  const rows = [];
  let current = '';
  let inQuotes = false;
  let row = [];
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"') {
      if (inQuotes && text[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      row.push(current);
      current = '';
    } else if ((char === '\n' || char === '\r') && !inQuotes) {
      if (char === '\r' && text[i + 1] === '\n') {
        i += 1;
      }
      row.push(current);
      rows.push(row);
      row = [];
      current = '';
    } else {
      current += char;
    }
  }
  if (current.length > 0 || row.length) {
    row.push(current);
    rows.push(row);
  }
  return rows.map((cells) => cells.map((cell) => cell.trim()));
}

function escapeCSVCell(cell) {
  if (cell == null) return '';
  const needsQuotes = /[",\n]/.test(cell);
  let value = cell.replace(/"/g, '""');
  if (needsQuotes) {
    value = `"${value}"`;
  }
  return value;
}

function keywordCounts(lessons) {
  const counts = new Map();
  lessons.forEach((lesson) => {
    const text = `${lesson.challenge} ${lesson.solution}`
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ');
    text
      .split(/\s+/)
      .filter((token) => token && !STOP_WORDS.has(token))
      .forEach((token) => {
        counts.set(token, (counts.get(token) || 0) + 1);
      });
  });
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20);
}

function cleanUndefined(obj) {
  const result = { ...obj };
  Object.keys(result).forEach((key) => {
    if (result[key] === undefined) {
      delete result[key];
    }
  });
  return result;
}

function useToast() {
  const [toast, setToast] = useState(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.duration || 4000);
    return () => clearTimeout(t);
  }, [toast]);
  const show = useCallback((message, tone = 'info') => {
    setToast({ message, tone, duration: 4000 });
  }, []);
  const Toast = toast ? (
    <div
      className={`fixed top-4 right-4 z-50 rounded-lg px-4 py-3 shadow-lg transition ${
        toast.tone === 'error'
          ? 'bg-red-100 text-red-800'
          : toast.tone === 'success'
          ? 'bg-emerald-100 text-emerald-800'
          : 'bg-slate-800 text-white'
      }`}
    >
      {toast.message}
    </div>
  ) : null;
  return { show, Toast };
}

const Badge = ({ children, tone = 'default' }) => {
  const styles = {
    default: 'bg-slate-100 text-slate-700',
    info: 'bg-blue-100 text-blue-700',
    danger: 'bg-red-100 text-red-700',
    success: 'bg-emerald-100 text-emerald-700',
    warning: 'bg-amber-100 text-amber-700',
  };
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${styles[tone]}`}>
      {children}
    </span>
  );
};

const Modal = ({ open, onClose, title, children, actions }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 px-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-2xl rounded-lg bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-slate-500 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            aria-label="Close modal"
          >
            ×
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto px-6 py-4">{children}</div>
        {actions ? <div className="flex justify-end gap-2 border-t border-slate-200 px-6 py-4">{actions}</div> : null}
      </div>
    </div>
  );
};

const Select = ({ label, value, onChange, options, placeholder, name }) => (
  <label className="flex flex-col text-sm font-medium text-slate-700">
    <span className="mb-1">{label}</span>
    <select
      name={name}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
    >
      <option value="">{placeholder || 'All'}</option>
      {options.map((opt) => (
        <option key={opt} value={opt}>
          {opt}
        </option>
      ))}
    </select>
  </label>
);

const Toolbar = ({ search, onSearch, filters, onFilterChange, onClear, onAddClick, onBulkClick, onAnalyzeClick }) => (
  <div className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-end lg:justify-between">
    <div className="flex flex-1 flex-col gap-3 lg:flex-row lg:items-end">
      <label className="flex flex-1 flex-col text-sm font-medium text-slate-700">
        <span className="mb-1 flex items-center gap-2"><Search className="h-4 w-4" /> Search</span>
        <div className="relative">
          <input
            type="search"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="Search challenges, solutions, projects..."
            className="w-full rounded-md border border-slate-300 px-3 py-2 pl-9 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <Search className="absolute left-2 top-2.5 h-4 w-4 text-slate-400" />
        </div>
      </label>
      <Select
        label="Category"
        value={filters.category}
        onChange={(value) => onFilterChange('category', value)}
        options={CATEGORY_OPTIONS}
        placeholder="All categories"
        name="category-filter"
      />
      <Select
        label="Severity"
        value={filters.severity}
        onChange={(value) => onFilterChange('severity', value)}
        options={SEVERITY_OPTIONS}
        placeholder="All severities"
        name="severity-filter"
      />
      <Select
        label="Impact"
        value={filters.impact}
        onChange={(value) => onFilterChange('impact', value)}
        options={IMPACT_OPTIONS}
        placeholder="All impacts"
        name="impact-filter"
      />
      <button
        type="button"
        onClick={onClear}
        className="inline-flex items-center justify-center rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
      >
        <Filter className="mr-2 h-4 w-4" /> Clear Filters
      </button>
    </div>
    <div className="flex flex-col gap-2 sm:flex-row">
      <button
        type="button"
        onClick={onAddClick}
        className="inline-flex items-center justify-center rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
      >
        <Plus className="mr-2 h-4 w-4" /> Add Lesson
      </button>
      <button
        type="button"
        onClick={onBulkClick}
        className="inline-flex items-center justify-center rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
      >
        <Upload className="mr-2 h-4 w-4" /> Bulk Paste
      </button>
      <button
        type="button"
        onClick={onAnalyzeClick}
        className="inline-flex items-center justify-center rounded-md border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-700 shadow-sm hover:bg-indigo-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
      >
        <BarChart2 className="mr-2 h-4 w-4" /> Analyze &amp; Import
      </button>
    </div>
  </div>
);

const KPIBlock = ({ label, value, description }) => (
  <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
    <p className="text-sm font-medium text-slate-500">{label}</p>
    <p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p>
    {description ? <p className="mt-1 text-xs text-slate-500">{description}</p> : null}
  </div>
);

const Dashboard = ({ lessons, onKeywordClick }) => {
  const totalLessons = lessons.length;
  const criticalCount = lessons.filter((l) => l.severity === 'Critical').length;
  const categoryCount = useMemo(() => {
    const map = new Map();
    lessons.forEach((lesson) => {
      map.set(lesson.category, (map.get(lesson.category) || 0) + 1);
    });
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [lessons]);

  const topCategories = categoryCount.slice(0, 5);
  const recurringTokens = useMemo(() => {
    const recurring = lessons.filter((l) => l.frequency !== 'Once');
    return keywordCounts(recurring);
  }, [lessons]);

  const highImpact = useMemo(() => {
    return lessons
      .filter((lesson) => lesson.impact === 'High')
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 5);
  }, [lessons]);

  return (
    <section className="grid gap-4 lg:grid-cols-3">
      <div className="lg:col-span-1">
        <div className="grid gap-4 sm:grid-cols-3">
          <KPIBlock label="Total Lessons" value={totalLessons} description="All recorded learnings" />
          <KPIBlock label="Critical" value={criticalCount} description="Severity critical" />
          <KPIBlock
            label="Categories"
            value={categoryCount.length}
            description="Distinct categories tracked"
          />
        </div>
      </div>
      <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
        <h3 className="text-sm font-semibold text-slate-700">Top Categories</h3>
        <ul className="mt-3 space-y-2">
          {topCategories.length ? (
            topCategories.map(([category, count]) => (
              <li key={category} className="flex items-center justify-between text-sm text-slate-600">
                <span>{category}</span>
                <Badge tone="info">{count}</Badge>
              </li>
            ))
          ) : (
            <li className="text-sm text-slate-500">No data yet.</li>
          )}
        </ul>
      </div>
      <div className="grid gap-4 lg:grid-cols-1">
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <h3 className="text-sm font-semibold text-slate-700">Recurring Challenge Keywords</h3>
          <div className="mt-3 flex flex-wrap gap-2">
            {recurringTokens.length ? (
              recurringTokens.map(([term, count]) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => onKeywordClick(term)}
                  className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {term} <span className="rounded-full bg-white px-1.5 py-0.5 text-[10px] text-indigo-600">{count}</span>
                </button>
              ))
            ) : (
              <p className="text-sm text-slate-500">No recurring insights yet.</p>
            )}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <h3 className="text-sm font-semibold text-slate-700">Recent High Impact Solutions</h3>
          <ul className="mt-3 space-y-3 text-sm text-slate-600">
            {highImpact.length ? (
              highImpact.map((lesson) => (
                <li key={lesson.id} className="rounded-md border border-slate-100 p-3">
                  <p className="font-medium text-slate-800">{lesson.solution}</p>
                  <p className="mt-1 text-xs text-slate-500">{formatDate(lesson.createdAt)}</p>
                </li>
              ))
            ) : (
              <li className="text-sm text-slate-500">No high impact solutions recorded.</li>
            )}
          </ul>
        </div>
      </div>
    </section>
  );
};

const LessonCard = ({ lesson, onEdit, onDelete }) => (
  <article className="flex h-full flex-col justify-between rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold text-slate-900" title={lesson.challenge}>
          {lesson.challenge.slice(0, 80)}
          {lesson.challenge.length > 80 ? '…' : ''}
        </h4>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => onEdit(lesson)}
            className="rounded-md p-1 text-indigo-600 hover:bg-indigo-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            aria-label={`Edit lesson ${lesson.id}`}
          >
            <Edit3 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(lesson)}
            className="rounded-md p-1 text-red-600 hover:bg-red-50 focus:outline-none focus:ring-2 focus:ring-red-500"
            aria-label={`Delete lesson ${lesson.id}`}
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>
      <p className="text-sm text-slate-600">{lesson.solution}</p>
      {lesson.projectName ? (
        <p className="text-xs text-slate-500">Project: {lesson.projectName}</p>
      ) : null}
      {lesson.contextUrl ? (
        <a
          href={lesson.contextUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-medium text-indigo-600 hover:underline"
        >
          Context Link
        </a>
      ) : null}
    </div>
    <div className="mt-4 flex flex-wrap gap-2 text-xs">
      <Badge tone="info">{lesson.category}</Badge>
      <Badge tone={lesson.severity === 'Critical' ? 'danger' : lesson.severity === 'High' ? 'warning' : 'default'}>
        Severity: {lesson.severity}
      </Badge>
      <Badge tone={lesson.impact === 'High' ? 'success' : 'default'}>Impact: {lesson.impact}</Badge>
      <Badge tone="default">{lesson.frequency}</Badge>
    </div>
  </article>
);

const LessonsGrid = ({ lessons, onEdit, onDelete }) => (
  <section className="mt-6">
    <div className="flex items-center justify-between">
      <h3 className="text-lg font-semibold text-slate-800">Lessons Repository</h3>
      <p className="text-sm text-slate-500">{lessons.length} lessons shown</p>
    </div>
    <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {lessons.length ? (
        lessons.map((lesson) => <LessonCard key={lesson.id} lesson={lesson} onEdit={onEdit} onDelete={onDelete} />)
      ) : (
        <p className="col-span-full text-sm text-slate-500">No lessons match the current filters.</p>
      )}
    </div>
  </section>
);

const LessonForm = ({ initialValues, onSubmit, submitting }) => {
  const [form, setForm] = useState(() => ({
    challenge: initialValues?.challenge || '',
    solution: initialValues?.solution || '',
    category: initialValues?.category || CATEGORY_OPTIONS[0],
    severity: initialValues?.severity || SEVERITY_OPTIONS[1],
    impact: initialValues?.impact || IMPACT_OPTIONS[1],
    frequency: initialValues?.frequency || FREQUENCY_OPTIONS[0],
    projectName: initialValues?.projectName || '',
    contextUrl: initialValues?.contextUrl || '',
  }));
  const [errors, setErrors] = useState([]);

  useEffect(() => {
    setForm({
      challenge: initialValues?.challenge || '',
      solution: initialValues?.solution || '',
      category: initialValues?.category || CATEGORY_OPTIONS[0],
      severity: initialValues?.severity || SEVERITY_OPTIONS[1],
      impact: initialValues?.impact || IMPACT_OPTIONS[1],
      frequency: initialValues?.frequency || FREQUENCY_OPTIONS[0],
      projectName: initialValues?.projectName || '',
      contextUrl: initialValues?.contextUrl || '',
    });
  }, [initialValues]);

  const handleSubmit = (e) => {
    e.preventDefault();
    const { valid, errors: errs, normalized } = validateLesson(form);
    if (!valid) {
      setErrors(errs);
      return;
    }
    onSubmit(normalized)
      .then(() => {
        setErrors([]);
        if (!initialValues) {
          setForm({
            challenge: '',
            solution: '',
            category: CATEGORY_OPTIONS[0],
            severity: SEVERITY_OPTIONS[1],
            impact: IMPACT_OPTIONS[1],
            frequency: FREQUENCY_OPTIONS[0],
            projectName: '',
            contextUrl: '',
          });
        }
      })
      .catch((error) => {
        setErrors([error.message || 'Failed to save lesson']);
      });
  };

  const handleChange = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {errors.length ? (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <ul className="list-disc pl-5">
            {errors.map((err) => (
              <li key={err}>{err}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <label className="flex flex-col text-sm font-medium text-slate-700">
        <span className="mb-1">Challenge *</span>
        <textarea
          required
          minLength={10}
          value={form.challenge}
          onChange={(e) => handleChange('challenge', e.target.value)}
          rows={3}
          className="rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </label>
      <label className="flex flex-col text-sm font-medium text-slate-700">
        <span className="mb-1">Solution *</span>
        <textarea
          required
          minLength={10}
          value={form.solution}
          onChange={(e) => handleChange('solution', e.target.value)}
          rows={3}
          className="rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col text-sm font-medium text-slate-700">
          <span className="mb-1">Category *</span>
          <select
            value={form.category}
            onChange={(e) => handleChange('category', e.target.value)}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {CATEGORY_OPTIONS.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-sm font-medium text-slate-700">
          <span className="mb-1">Severity *</span>
          <select
            value={form.severity}
            onChange={(e) => handleChange('severity', e.target.value)}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {SEVERITY_OPTIONS.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-sm font-medium text-slate-700">
          <span className="mb-1">Impact *</span>
          <select
            value={form.impact}
            onChange={(e) => handleChange('impact', e.target.value)}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {IMPACT_OPTIONS.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-sm font-medium text-slate-700">
          <span className="mb-1">Frequency *</span>
          <select
            value={form.frequency}
            onChange={(e) => handleChange('frequency', e.target.value)}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {FREQUENCY_OPTIONS.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="flex flex-col text-sm font-medium text-slate-700">
        <span className="mb-1">Project Name</span>
        <input
          type="text"
          value={form.projectName}
          onChange={(e) => handleChange('projectName', e.target.value)}
          className="rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </label>
      <label className="flex flex-col text-sm font-medium text-slate-700">
        <span className="mb-1">Context Link</span>
        <input
          type="url"
          pattern="https?://.*"
          value={form.contextUrl}
          onChange={(e) => handleChange('contextUrl', e.target.value)}
          placeholder="https://example.com"
          className="rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </label>
      <div className="flex justify-end">
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting ? 'Saving…' : 'Save Lesson'}
        </button>
      </div>
    </form>
  );
};


const BulkPasteImport = ({ open, onClose, onImport, onPreviewKeyword }) => {
  const [rawText, setRawText] = useState('');
  const [rows, setRows] = useState([]);
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    if (!open) {
      setRawText('');
      setRows([]);
    }
  }, [open]);

  const handleProcess = () => {
    setProcessing(true);
    const parsedRows = parseTSV(rawText);
    const mapped = parsedRows.map((cells, idx) => {
      const [challenge, solution, category, severity, impact, frequency, projectName, contextUrl] = cells;
      const { valid, errors, normalized } = validateLesson({
        challenge,
        solution,
        category,
        severity,
        impact,
        frequency,
        projectName,
        contextUrl,
      });
      return {
        index: idx + 1,
        raw: cells,
        valid,
        errors,
        lesson: valid ? normalized : null,
      };
    });
    setRows(mapped);
    setProcessing(false);
  };

  const handleImport = () => {
    const validLessons = rows.filter((row) => row.valid).map((row) => row.lesson);
    onImport(validLessons).then(() => {
      setRawText('');
      setRows([]);
      onClose();
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Bulk Paste Import"
      actions={
        rows.length ? (
          <button
            type="button"
            onClick={handleImport}
            disabled={!rows.some((row) => row.valid)}
            className="inline-flex items-center rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            Import Valid Rows
          </button>
        ) : null
      }
    >
      <div className="space-y-4 text-sm">
        <p className="text-slate-600">
          Paste tab-separated values matching the expected columns. Invalid rows will be flagged and skipped.
        </p>
        <textarea
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          rows={8}
          className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          placeholder="challenge\tsolution\tcategory\tseverity\timpact\tfrequency\tprojectName\tcontextUrl"
        />
        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleProcess}
            disabled={!rawText.trim() || processing}
            className="inline-flex items-center rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {processing ? 'Processing…' : 'Preview Rows'}
          </button>
        </div>
        {rows.length ? (
          <div className="overflow-hidden rounded-lg border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-3 py-2 text-left font-semibold text-slate-600">#</th>
                  <th className="px-3 py-2 text-left font-semibold text-slate-600">Challenge</th>
                  <th className="px-3 py-2 text-left font-semibold text-slate-600">Status</th>
                  <th className="px-3 py-2 text-left font-semibold text-slate-600">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {rows.map((row) => (
                  <tr key={row.index} className="hover:bg-slate-50">
                    <td className="px-3 py-2 align-top text-slate-500">{row.index}</td>
                    <td className="px-3 py-2 text-slate-700">
                      <button
                        type="button"
                        className="text-left text-indigo-600 hover:underline"
                        onClick={() => row.raw[0] && onPreviewKeyword(row.raw[0].split(/\s+/)[0])}
                      >
                        {row.raw[0]}
                      </button>
                    </td>
                    <td className="px-3 py-2 align-top">
                      {row.valid ? <Badge tone="success">Valid</Badge> : <Badge tone="danger">Invalid</Badge>}
                    </td>
                    <td className="px-3 py-2 text-slate-500">
                      {row.valid ? 'Ready to import' : row.errors.join('; ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </Modal>
  );
};

const StepperNav = ({ steps, currentStep, onStepChange }) => (
  <ol className="flex flex-wrap gap-3">
    {steps.map((step, index) => {
      const state =
        index === currentStep ? 'current' : index < currentStep ? 'complete' : 'upcoming';
      return (
        <li key={step}>
          <button
            type="button"
            onClick={() => onStepChange(index)}
            className={`flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
              state === 'current'
                ? 'bg-indigo-600 text-white'
                : state === 'complete'
                ? 'bg-emerald-100 text-emerald-700'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-white/30 bg-white/20 text-[10px]">
              {index + 1}
            </span>
            {step}
          </button>
        </li>
      );
    })}
  </ol>
);

const AnalyzeImportStepper = ({ open, onClose, onImport, onKeywordClick }) => {
  const steps = ['Upload & Context', 'Process & Analyze', 'Review Preview', 'Import or Export'];
  const [step, setStep] = useState(0);
  const [fileName, setFileName] = useState('');
  const [projectName, setProjectName] = useState('');
  const [rawText, setRawText] = useState('');
  const [rows, setRows] = useState([]);
  const [keywords, setKeywords] = useState([]);
  const [processing, setProcessing] = useState(false);
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (!open) {
      setStep(0);
      setFileName('');
      setProjectName('');
      setRawText('');
      setRows([]);
      setKeywords([]);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }, [open]);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      alert('File too large (limit 5MB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = (event) => {
      setRawText(event.target?.result || '');
      setFileName(file.name);
      setStep(1);
    };
    reader.readAsText(file);
  };

  const handleProcess = () => {
    if (!rawText) return;
    setProcessing(true);
    const parsed = parseCSV(rawText);
    if (!parsed.length) {
      setProcessing(false);
      return;
    }
    const [headerRow, ...dataRows] = parsed;
    const headers = headerRow.map((h) => h.toLowerCase());
    const required = ['challenge', 'solution', 'category', 'severity', 'impact', 'frequency'];
    const missing = required.filter((col) => !headers.includes(col));
    if (missing.length) {
      setRows([
        {
          index: 0,
          valid: false,
          errors: [`Missing required headers: ${missing.join(', ')}`],
          raw: [],
        },
      ]);
      setProcessing(false);
      setStep(2);
      return;
    }
    const headerMap = headers.reduce((acc, header, idx) => {
      acc[header] = idx;
      return acc;
    }, {});

    const parsedRows = dataRows
      .filter((r) => r.length && r.some((cell) => cell.trim()))
      .map((cells, idx) => {
        const extract = (name) => cells[headerMap[name]] || '';
        const base = {
          challenge: extract('challenge'),
          solution: extract('solution'),
          category: extract('category'),
          severity: extract('severity'),
          impact: extract('impact'),
          frequency: extract('frequency'),
          projectName: extract('projectname') || projectName,
          contextUrl: extract('contexturl'),
        };
        const { valid, errors, normalized } = validateLesson(base);
        return {
          index: idx + 1,
          valid,
          errors,
          lesson: valid ? normalized : null,
          raw: cells,
        };
      });
    const validLessons = parsedRows.filter((row) => row.valid).map((row) => row.lesson);
    setRows(parsedRows);
    setKeywords(keywordCounts(validLessons));
    setProcessing(false);
    setStep(2);
  };

  const handleExport = () => {
    const validLessons = rows.filter((row) => row.valid).map((row) => row.lesson);
    if (!validLessons.length) return;
    const header = ['challenge', 'solution', 'category', 'severity', 'impact', 'frequency', 'projectName', 'contextUrl'];
    const csv = [header.join(',')]
      .concat(
        validLessons.map((lesson) =>
          header
            .map((key) => escapeCSVCell(lesson[key] ? String(lesson[key]) : ''))
            .join(',')
        )
      )
      .join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName ? fileName.replace(/\.csv$/i, '') + '-analyzed.csv' : 'kms-lessons.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const handleImport = () => {
    const validLessons = rows.filter((row) => row.valid).map((row) => row.lesson);
    if (!validLessons.length) return;
    onImport(validLessons).then(() => {
      onClose();
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Analyze & Import Lessons"
      actions={
        step === 3 ? (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleExport}
              disabled={!rows.some((row) => row.valid)}
              className="inline-flex items-center rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Download className="mr-2 h-4 w-4" /> Export as CSV
            </button>
            <button
              type="button"
              onClick={handleImport}
              disabled={!rows.some((row) => row.valid)}
              className="inline-flex items-center rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Import to KMS
            </button>
          </div>
        ) : null
      }
    >
      <div className="space-y-6 text-sm">
        <StepperNav steps={steps} currentStep={step} onStepChange={setStep} />
        {step === 0 ? (
          <div className="space-y-4">
            <p className="text-slate-600">Upload a CSV file with the expected headers. Provide an optional project name that will apply to all imported rows.</p>
            <div>
              <label className="flex flex-col gap-2">
                <span className="text-sm font-medium text-slate-700">Project Name</span>
                <input
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </label>
            </div>
            <div>
              <label className="flex flex-col gap-2">
                <span className="text-sm font-medium text-slate-700">CSV File</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleFileChange}
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </label>
            </div>
          </div>
        ) : null}
        {step === 1 ? (
          <div className="space-y-4">
            <p className="text-slate-600">Process the uploaded CSV to validate lessons and analyze keywords.</p>
            <button
              type="button"
              onClick={handleProcess}
              disabled={!rawText || processing}
              className="inline-flex items-center rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {processing ? 'Processing…' : 'Run Analysis'}
            </button>
          </div>
        ) : null}
        {step === 2 ? (
          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <h4 className="text-sm font-semibold text-slate-700">Top Keywords</h4>
              <ul className="mt-3 space-y-2">
                {keywords.length ? (
                  keywords.map(([term, count]) => (
                    <li key={term}>
                      <button
                        type="button"
                        onClick={() => {
                          onKeywordClick(term);
                          setStep(3);
                        }}
                        className="flex w-full items-center justify-between rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-700 hover:bg-indigo-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <span>{term}</span>
                        <span className="rounded-full bg-white px-2 py-0.5 text-[10px] text-indigo-600">{count}</span>
                      </button>
                    </li>
                  ))
                ) : (
                  <li className="text-xs text-slate-500">No keywords available yet.</li>
                )}
              </ul>
            </div>
            <div>
              <h4 className="text-sm font-semibold text-slate-700">Parsed Lessons Preview</h4>
              <div className="mt-3 max-h-64 overflow-y-auto rounded-md border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="px-3 py-2 text-left font-semibold text-slate-600">#</th>
                      <th className="px-3 py-2 text-left font-semibold text-slate-600">Challenge</th>
                      <th className="px-3 py-2 text-left font-semibold text-slate-600">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {rows.map((row) => (
                      <tr key={row.index} className="hover:bg-slate-50">
                        <td className="px-3 py-2 text-slate-500">{row.index}</td>
                        <td className="px-3 py-2 text-slate-700">{row.raw[0]}</td>
                        <td className="px-3 py-2">{row.valid ? <Badge tone="success">Valid</Badge> : <Badge tone="danger">Invalid</Badge>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : null}
        {step === 3 ? (
          <div className="space-y-3 text-slate-600">
            <p>Import {rows.filter((row) => row.valid).length} validated lessons or export them to CSV for sharing.</p>
            <p className="text-xs text-slate-500">Invalid rows have been excluded from the final dataset.</p>
          </div>
        ) : null}
      </div>
    </Modal>
  );
};

const EditLessonModal = ({ open, lesson, onClose, onSave }) => {
  const [saving, setSaving] = useState(false);
  if (!lesson) return null;
  return (
    <Modal open={open} onClose={onClose} title="Edit Lesson">
      <LessonForm
        initialValues={lesson}
        submitting={saving}
        onSubmit={(values) => {
          setSaving(true);
          return onSave(values).finally(() => setSaving(false));
        }}
      />
    </Modal>
  );
};

function createDisabledService() {
  const reject = () => Promise.reject(new Error('Set an App ID to enable Firestore operations.'));
  return {
    list: reject,
    addOne: reject,
    addMany: reject,
    update: reject,
    remove: reject,
    clearAll: reject,
  };
}

function createFirebaseDataService(db, appId, show) {
  if (!appId) return createDisabledService();
  const lessonsCollection = collection(db, 'artifacts', appId, 'public', 'data', 'lessons');
  return {
    list: async () => {
      const snap = await getDocs(query(lessonsCollection, orderBy('createdAt', 'desc')));
      return snap.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }));
    },
    addOne: async (data) => {
      const docRef = doc(lessonsCollection);
      const payload = cleanUndefined({ ...data, createdAt: Date.now() });
      await setDoc(docRef, payload);
      const lesson = { id: docRef.id, ...payload };
      show('Lesson added', 'success');
      return lesson;
    },
    addMany: async (items) => {
      if (!items.length) return [];
      const batch = writeBatch(db);
      const timestamp = Date.now();
      const added = items.map((item, index) => {
        const docRef = doc(lessonsCollection);
        const payload = cleanUndefined({ ...item, createdAt: timestamp + index });
        batch.set(docRef, payload);
        return { id: docRef.id, ...payload };
      });
      await batch.commit();
      show(`Imported ${added.length} lessons`, 'success');
      return added;
    },
    update: async (id, patch) => {
      const docRef = doc(lessonsCollection, id);
      await updateDoc(docRef, cleanUndefined({ ...patch, updatedAt: Date.now() }));
      show('Lesson updated', 'success');
    },
    remove: async (id) => {
      const docRef = doc(lessonsCollection, id);
      await deleteDoc(docRef);
      show('Lesson deleted', 'success');
    },
    clearAll: async () => {
      const snap = await getDocs(lessonsCollection);
      if (!snap.empty) {
        const batch = writeBatch(db);
        snap.docs.forEach((docSnap) => batch.delete(docSnap.ref));
        await batch.commit();
      }
      show('All lessons cleared', 'info');
    },
  };
}

const FirestoreControls = ({ appIdInput, onAppIdChange, onApply, activeAppId, status }) => (
  <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-700 shadow-sm lg:flex-row lg:items-center lg:justify-between">
    <div className="flex items-center gap-3">
      <Database className="h-5 w-5 text-indigo-500" />
      <div>
        <p className="font-semibold text-slate-800">Firestore Workspace</p>
        <p className="text-xs text-slate-500">Current path: /artifacts/{activeAppId || '—'}/public/data/lessons</p>
        {status === 'loading' ? <p className="text-xs text-indigo-600">Connecting…</p> : null}
        {status === 'error' ? <p className="text-xs text-red-600">Connection failed. Check your app ID and Firestore rules.</p> : null}
      </div>
    </div>
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onApply();
      }}
      className="flex flex-col gap-2 sm:flex-row"
    >
      <label className="flex flex-1 flex-col text-xs font-medium text-slate-600">
        <span className="mb-1">App ID</span>
        <input
          value={appIdInput}
          onChange={(e) => onAppIdChange(e.target.value)}
          className="rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          placeholder="demo-app"
        />
      </label>
      <button
        type="submit"
        className="inline-flex items-center justify-center rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
      >
        Apply
      </button>
    </form>
  </div>
);

export default function KMSApp() {
  const [appId, setAppId] = useState('demo-app');
  const [appIdInput, setAppIdInput] = useState('demo-app');
  const [lessons, setLessons] = useState([]);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({ category: '', severity: '', impact: '' });
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isBulkOpen, setIsBulkOpen] = useState(false);
  const [isAnalyzeOpen, setIsAnalyzeOpen] = useState(false);
  const [editingLesson, setEditingLesson] = useState(null);
  const [connectionStatus, setConnectionStatus] = useState('idle');
  const { show, Toast } = useToast();

  const dataService = useMemo(() => createFirebaseDataService(firebaseDb, appId, show), [appId, show]);

  useEffect(() => {
    if (!appId) {
      setLessons([]);
      return;
    }
    setConnectionStatus('loading');
    const q = query(collection(firebaseDb, 'artifacts', appId, 'public', 'data', 'lessons'), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const fetched = snapshot.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }));
        setLessons(fetched);
        setConnectionStatus('ready');
      },
      (error) => {
        console.error('Failed to load lessons', error);
        setConnectionStatus('error');
        show('Failed to load lessons. Verify Firestore configuration.', 'error');
      }
    );
    return () => unsubscribe();
  }, [appId, show]);

  const filteredLessons = useMemo(() => {
    return lessons.filter((lesson) => {
      const haystack = `${lesson.challenge} ${lesson.solution} ${lesson.projectName || ''}`.toLowerCase();
      const queryText = search.trim().toLowerCase();
      if (queryText && !haystack.includes(queryText)) {
        return false;
      }
      if (filters.category && lesson.category !== filters.category) {
        return false;
      }
      if (filters.severity && lesson.severity !== filters.severity) {
        return false;
      }
      if (filters.impact && lesson.impact !== filters.impact) {
        return false;
      }
      return true;
    });
  }, [lessons, search, filters]);

  const handleAddLesson = useCallback(
    (data) => dataService.addOne(data),
    [dataService]
  );

  const handleEditLesson = useCallback(
    (values) => dataService.update(editingLesson.id, values).then(() => setEditingLesson(null)),
    [dataService, editingLesson]
  );

  const handleDeleteLesson = useCallback(
    (lesson) => {
      if (window.confirm('Delete this lesson?')) {
        dataService.remove(lesson.id);
      }
    },
    [dataService]
  );

  const handleKeywordFilter = useCallback((term) => {
    setSearch(term);
  }, []);

  const handleBulkImport = useCallback(
    (lessonsToImport) => dataService.addMany(lessonsToImport),
    [dataService]
  );

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold text-slate-900">Knowledge Management System (Firestore)</h1>
        <p className="text-sm text-slate-600">
          Capture, organize, and analyze lessons learned with real-time updates from Firebase Firestore.
        </p>
      </header>
      <FirestoreControls
        appIdInput={appIdInput}
        onAppIdChange={setAppIdInput}
        onApply={() => setAppId(appIdInput.trim())}
        activeAppId={appId}
        status={connectionStatus}
      />
      <Toolbar
        search={search}
        onSearch={setSearch}
        filters={filters}
        onFilterChange={(key, value) => setFilters((prev) => ({ ...prev, [key]: value }))}
        onClear={() => {
          setFilters({ category: '', severity: '', impact: '' });
          setSearch('');
        }}
        onAddClick={() => setIsAddOpen(true)}
        onBulkClick={() => setIsBulkOpen(true)}
        onAnalyzeClick={() => setIsAnalyzeOpen(true)}
      />
      <Dashboard lessons={lessons} onKeywordClick={handleKeywordFilter} />
      <LessonsGrid
        lessons={filteredLessons}
        onEdit={(lesson) => setEditingLesson(lesson)}
        onDelete={handleDeleteLesson}
      />
      <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-800">Add Lesson</h2>
        <p className="mt-1 text-sm text-slate-600">Document learnings as they happen to build resilient teams and processes.</p>
        <div className="mt-4">
          <LessonForm onSubmit={handleAddLesson} submitting={false} />
        </div>
      </section>

      <BulkPasteImport
        open={isBulkOpen}
        onClose={() => setIsBulkOpen(false)}
        onImport={handleBulkImport}
        onPreviewKeyword={handleKeywordFilter}
      />
      <AnalyzeImportStepper
        open={isAnalyzeOpen}
        onClose={() => setIsAnalyzeOpen(false)}
        onImport={handleBulkImport}
        onKeywordClick={handleKeywordFilter}
      />
      <EditLessonModal
        open={Boolean(editingLesson)}
        lesson={editingLesson}
        onClose={() => setEditingLesson(null)}
        onSave={handleEditLesson}
      />
      {Toast}
      <Modal open={isAddOpen} onClose={() => setIsAddOpen(false)} title="Add Lesson">
        <LessonForm
          onSubmit={(data) =>
            handleAddLesson(data).then(() => {
              setIsAddOpen(false);
            })
          }
          submitting={false}
        />
      </Modal>
    </div>
  );
}

