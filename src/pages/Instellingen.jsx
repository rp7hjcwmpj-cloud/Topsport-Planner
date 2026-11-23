import { useState, useEffect, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { useSchoolYear } from '../contexts/SchoolYearContext'
import AppBar from '../components/AppBar'
import Icoon from '../components/Icoon'
import PtaBeheer from '../components/PtaBeheer'
import ToetslokaalInstelling from '../components/ToetslokaalInstelling'
import ToetsLengtes from '../components/ToetsLengtes'
import RollenBeheer from '../components/RollenBeheer'
import KlasschermInstelling from '../components/KlasschermInstelling'
import ZermeloInstelling from '../components/ZermeloInstelling'

// ─── Tab constants ─────────────────────────────────────────────────────────────
const TABS = ['School', 'Rollen']

// ─── Vakkenkiezer: vaste lijst van vakafkortingen ─────────────────────────────
const SUBJECT_LIST = [
  'NE', 'FA', 'DU', 'EN', 'SP', 'LA', 'GR', 'WI', 'WiA', 'WiB', 'NA', 'SK',
  'BI', 'AK', 'GS', 'EC', 'BEC', 'MA', 'FI', 'CKV', 'BV', 'MU', 'LO', 'INF', 'BSM',
]

// ─── Logo verkleinen tot hoogstens 400 px en als data-URL teruggeven ──────────
function verkleinLogo(file) {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      const schaal = Math.min(1, 400 / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * schaal); c.height = Math.round(img.height * schaal)
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
      resolve(c.toDataURL('image/png'))
      URL.revokeObjectURL(img.src)
    }
    img.onerror = () => resolve(null)
    img.src = URL.createObjectURL(file)
  })
}

// ─── Shared UI helpers ─────────────────────────────────────────────────────────
function Btn({ onClick, children, variant = 'primary', disabled = false, type = 'button', style: xtra = {} }) {
  const base = {
    padding: '8px 18px', borderRadius: 8, fontSize: 14, fontWeight: 600,
    cursor: disabled ? 'not-allowed' : 'pointer', border: 'none',
    opacity: disabled ? 0.5 : 1, transition: 'opacity .15s', ...xtra,
  }
  const theme = {
    primary:   { background: '#2D82B5', color: '#fff' },
    secondary: { background: '#EDEBE7', color: '#333', border: '1.5px solid #E7E4DE' },
    danger:    { background: '#fee2e2', color: '#b91c1c', border: '1.5px solid #fca5a5' },
    ghost:     { background: 'transparent', color: '#2D82B5', border: '1.5px solid #2D82B5' },
  }
  return <button type={type} onClick={onClick} disabled={disabled} style={{ ...base, ...theme[variant] }}>{children}</button>
}

function Field({ label, children, note }) {
  return (
    <div style={{ marginBottom: 18 }}>
      <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#555', marginBottom: 5 }}>{label}</label>
      {children}
      {note && <p style={{ margin: '4px 0 0', fontSize: 12, color: '#77756F' }}>{note}</p>}
    </div>
  )
}

function TextInput({ value, onChange, placeholder, type = 'text', style: xtra = {} }) {
  return (
    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
      <input
        type={type}
        value={value ?? ''}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        style={{
          width: '100%', boxSizing: 'border-box', padding: '9px 36px 9px 12px',
          border: '1.5px solid #E7E4DE', borderRadius: 8, fontSize: 14,
          fontFamily: 'inherit', outline: 'none', background: '#F7F6F3', ...xtra,
        }}
      />
      {value && (
        <button
          type="button" onClick={() => onChange('')}
          style={{
            position: 'absolute', right: 10, background: 'none', border: 'none',
            color: '#A8A59F', cursor: 'pointer', fontSize: 18, lineHeight: 1, padding: 0,
          }}
        >×</button>
      )}
    </div>
  )
}

function Section({ title, children }) {
  return (
    <div style={{
      background: '#fff', borderRadius: 16, border: '1px solid #F3D2A6',
      padding: '22px 24px', marginBottom: 20,
    }}>
      <h3 style={{ margin: '0 0 18px', fontSize: 15, fontWeight: 700, color: '#1E1F22' }}>{title}</h3>
      {children}
    </div>
  )
}

// ─── School tab ─────────────────────────────────────────────────────────────────
function SchoolTab() {
  const { effectiveSchoolId: schoolId, isOrgAdmin } = useAuth()
  const { schoolYears, activeYear, activeYearId, switchYear, createYear, updateYear } = useSchoolYear()
  // Naam en logo horen bij de organisatie: alleen de schoolbeheerder (en superadmin)
  const canEditOrg = isOrgAdmin

  // School naam + logo
  const [naam, setNaam]               = useState('')
  const [logoFile, setLogoFile]       = useState(null)
  const [logoPreview, setLogoPreview] = useState(null)
  const [savingSchool, setSavingSchool]   = useState(false)
  const [savedSchool, setSavedSchool]     = useState(false)
  const fileRef = useRef()

  // Schooljaar form
  const [yearLabel, setYearLabel] = useState('')
  const [yearFrom, setYearFrom]   = useState('')
  const [yearTo, setYearTo]       = useState('')
  const [savingYear, setSavingYear]   = useState(false)
  const [savedYear, setSavedYear]     = useState(false)

  // New year form
  const [showNewYear, setShowNewYear]   = useState(false)
  const [newLabel, setNewLabel]         = useState('')
  const [newFrom, setNewFrom]           = useState('')
  const [newTo, setNewTo]               = useState('')
  const [creatingYear, setCreatingYear] = useState(false)

  // Periodetypes — "Regulier" (vast) + eigen types die de school zelf aanmaakt
  const [periodTypes, setPeriodTypes]           = useState([]) // rijen uit school_period_types
  const [periodSubTab, setPeriodSubTab]         = useState('regulier') // 'regulier' | type.id
  const [addingPeriodType, setAddingPeriodType] = useState(false)
  const [newPeriodTypeName, setNewPeriodTypeName] = useState('')
  const [editingTypeName, setEditingTypeName]   = useState('')
  const [savingTypeName, setSavingTypeName]     = useState(false)
  const [savedTypeName, setSavedTypeName]       = useState(false)

  // Periodes per type — key is 'regulier' of het type-id
  const [periodsByType, setPeriodsByType]       = useState({})
  const [deletedIdsByType, setDeletedIdsByType] = useState({})
  const [savingByType, setSavingByType]         = useState({})
  const [savedByType, setSavedByType]           = useState({})

  // Vakanties
  const [vakanties, setVakanties]       = useState([])
  const [deletedVakIds, setDeletedVakIds] = useState([])
  const [savingVak, setSavingVak]       = useState(false)
  const [savedVak, setSavedVak]         = useState(false)

  // Studiedagen
  const [studiedagen, setStudiedagen]   = useState([])
  const [deletedStuIds, setDeletedStuIds] = useState([])
  const [savingStu, setSavingStu]       = useState(false)
  const [savedStu, setSavedStu]         = useState(false)

  // Toetsweken
  const [toetsweken, setToetsweken]     = useState([])
  const [deletedTwIds, setDeletedTwIds] = useState([])
  const [savingTw, setSavingTw]         = useState(false)
  const [savedTw, setSavedTw]           = useState(false)

  // Vakkenkiezer
  const [subjectRows, setSubjectRows]       = useState({}) // code → { id, enabled, is_custom }
  const [savingSubject, setSavingSubject]   = useState(null) // code die net opgeslagen wordt
  const [addingSubject, setAddingSubject]   = useState(false)
  const [newSubjectCode, setNewSubjectCode] = useState('')

  // Load school name + logo
  useEffect(() => {
    if (!schoolId) return
    supabase.from('organizations').select('name, logo_url').eq('id', schoolId).single()
      .then(({ data }) => {
        if (data) {
          setNaam(data.name ?? '')
          setLogoPreview(data.logo_url ?? null)
        }
      })
  }, [schoolId])

  // Load periodetypes (niet schooljaar-gebonden)
  useEffect(() => {
    if (!schoolId) return
    supabase.from('school_period_types').select('id, name')
      .eq('school_id', schoolId).order('created_at')
      .then(({ data }) => setPeriodTypes(data ?? []))
  }, [schoolId])

  // Sync het naam-veld van het geselecteerde periodetype
  useEffect(() => {
    if (periodSubTab === 'regulier') { setEditingTypeName(''); return }
    const t = periodTypes.find(t => t.id === periodSubTab)
    setEditingTypeName(t?.name ?? '')
  }, [periodSubTab, periodTypes])

  // Load vakkenkiezer (niet schooljaar-gebonden)
  useEffect(() => {
    if (!schoolId) return
    supabase.from('school_subjects').select('id, code, enabled, is_custom')
      .eq('school_id', schoolId)
      .then(({ data }) => {
        const map = {}
        ;(data ?? []).forEach(r => { map[r.code] = r })
        setSubjectRows(map)
      })
  }, [schoolId])

  // Sync year form when activeYear changes
  useEffect(() => {
    if (activeYear) {
      setYearLabel(activeYear.label ?? '')
      setYearFrom(activeYear.year_from ?? '')
      setYearTo(activeYear.year_to ?? '')
    } else { setYearLabel(''); setYearFrom(''); setYearTo('') }
  }, [activeYear])

  // Load year-scoped data
  useEffect(() => {
    if (!schoolId || !activeYearId) {
      setPeriodsByType({})
      setVakanties([]); setStudiedagen([]); setToetsweken([])
      return
    }
    loadPeriods()

    supabase.from('spec_days').select('*')
      .eq('school_id', schoolId).eq('school_year_id', activeYearId).order('date_from')
      .then(({ data }) => {
        const all = data ?? []
        setVakanties(all.filter(r => r.type === 'vakantie').map(r => ({ ...r, _key: r.id })))
        setStudiedagen(all.filter(r => r.type === 'studiedag').map(r => ({ ...r, _key: r.id })))
        setToetsweken(all.filter(r => r.type === 'toetsweek').map(r => ({ ...r, _key: r.id })))
      })
  }, [schoolId, activeYearId])

  // ── Save handlers ──

  async function saveSchool() {
    setSavingSchool(true)
    let logoUrl = logoPreview
    // Het logo wordt verkleind en als data-URL in de database bewaard (geen aparte opslag nodig)
    if (logoFile) logoUrl = await verkleinLogo(logoFile)
    await supabase.from('organizations').update({ name: naam, logo_url: logoUrl }).eq('id', schoolId)
    setLogoFile(null); setLogoPreview(logoUrl)
    setSavingSchool(false); setSavedSchool(true)
    setTimeout(() => setSavedSchool(false), 2000)
  }

  // Alle periodes van dit schooljaar laden en groeperen per type
  async function loadPeriods() {
    const { data } = await supabase.from('school_periods').select('*')
      .eq('school_id', schoolId).eq('school_year_id', activeYearId).order('date_from')
    const grouped = {}
    ;(data ?? []).forEach(r => {
      const key = r.period_type_id ?? 'regulier'
      ;(grouped[key] ??= []).push({ ...r, _key: r.id })
    })
    setPeriodsByType(grouped)
  }

  async function addPeriodType() {
    const name = newPeriodTypeName.trim()
    if (!name) return
    const { data, error } = await supabase.from('school_period_types')
      .insert({ school_id: schoolId, name }).select().single()
    if (!error && data) {
      setPeriodTypes(prev => [...prev, data])
      setPeriodSubTab(data.id)
      setNewPeriodTypeName(''); setAddingPeriodType(false)
    }
  }

  async function saveTypeName() {
    if (periodSubTab === 'regulier' || !editingTypeName.trim()) return
    setSavingTypeName(true)
    const { data, error } = await supabase.from('school_period_types')
      .update({ name: editingTypeName.trim() }).eq('id', periodSubTab)
      .select().single()
    if (!error && data) {
      setPeriodTypes(prev => prev.map(t => t.id === data.id ? data : t))
      setSavedTypeName(true); setTimeout(() => setSavedTypeName(false), 2000)
    }
    setSavingTypeName(false)
  }

  async function deletePeriodType(id) {
    if (!window.confirm('Dit periodetype verwijderen? Alle periodes van dit type gaan ook verloren.')) return
    await supabase.from('school_period_types').delete().eq('id', id)
    setPeriodTypes(prev => prev.filter(t => t.id !== id))
    setPeriodsByType(prev => { const n = { ...prev }; delete n[id]; return n })
    if (periodSubTab === id) setPeriodSubTab('regulier')
  }

  // Vakkenkiezer: toggle aan/uit — bewaart is_custom van bestaande rijen
  async function toggleSubject(code) {
    const wasEnabled = subjectRows[code]?.enabled === true
    setSavingSubject(code)
    const { data, error } = await supabase
      .from('school_subjects')
      .upsert({ school_id: schoolId, code, enabled: !wasEnabled }, { onConflict: 'school_id,code' })
      .select().single()
    if (!error) setSubjectRows(prev => ({ ...prev, [code]: data }))
    setSavingSubject(null)
  }

  // Vakkenkiezer: eigen afkorting toevoegen (meteen aangevinkt)
  async function addCustomSubject() {
    const code = newSubjectCode.trim().toUpperCase()
    if (!code) return
    setSavingSubject(code)
    const { data, error } = await supabase
      .from('school_subjects')
      .upsert({ school_id: schoolId, code, enabled: true, is_custom: true }, { onConflict: 'school_id,code' })
      .select().single()
    if (!error) {
      setSubjectRows(prev => ({ ...prev, [code]: data }))
      setNewSubjectCode(''); setAddingSubject(false)
    }
    setSavingSubject(null)
  }

  // Vakkenkiezer: eigen vak volledig verwijderen (alleen voor custom codes)
  async function deleteCustomSubject(code) {
    const row = subjectRows[code]
    if (!row?.id) return
    await supabase.from('school_subjects').delete().eq('id', row.id)
    setSubjectRows(prev => { const next = { ...prev }; delete next[code]; return next })
  }

  async function saveYear() {
    if (!activeYearId) return
    setSavingYear(true)
    try {
      await updateYear(activeYearId, { label: yearLabel, year_from: yearFrom || null, year_to: yearTo || null })
      setSavedYear(true); setTimeout(() => setSavedYear(false), 2000)
    } finally { setSavingYear(false) }
  }

  async function handleCreateYear() {
    if (!newLabel) return
    setCreatingYear(true)
    try {
      await createYear(newLabel, newFrom || null, newTo || null)
      setShowNewYear(false); setNewLabel(''); setNewFrom(''); setNewTo('')
    } finally { setCreatingYear(false) }
  }

  // Period CRUD — generiek per type-key ('regulier' of het periodetype-id)
  function periodHandlersFor(typeKey) {
    const list    = periodsByType[typeKey] ?? []
    const delIds  = deletedIdsByType[typeKey] ?? []
    const saving  = savingByType[typeKey] === true
    const saved   = savedByType[typeKey] === true
    return {
      list, saving, saved,
      add: () => setPeriodsByType(prev => ({
        ...prev,
        [typeKey]: [...(prev[typeKey] ?? []), { _key: `new_${Date.now()}`, name: '', date_from: '', date_to: '' }],
      })),
      upd: (key, f, v) => setPeriodsByType(prev => ({
        ...prev,
        [typeKey]: (prev[typeKey] ?? []).map(r => r._key === key ? { ...r, [f]: v } : r),
      })),
      del: (key) => {
        const row = list.find(r => r._key === key)
        if (row?.id) setDeletedIdsByType(prev => ({ ...prev, [typeKey]: [...(prev[typeKey] ?? []), row.id] }))
        setPeriodsByType(prev => ({ ...prev, [typeKey]: (prev[typeKey] ?? []).filter(r => r._key !== key) }))
      },
      save: async () => {
        setSavingByType(prev => ({ ...prev, [typeKey]: true }))
        try {
          for (const id of delIds) {
            const { error } = await supabase.from('school_periods').delete().eq('id', id)
            if (error) console.error('Delete period error:', error)
          }
          for (const row of list) {
            if (!row.name) continue
            const payload = {
              school_id: schoolId, school_year_id: activeYearId,
              name: row.name, period_type_id: typeKey === 'regulier' ? null : typeKey,
              date_from: row.date_from || null, date_to: row.date_to || null,
            }
            if (row.id) {
              const { error } = await supabase.from('school_periods').update(payload).eq('id', row.id)
              if (error) console.error('Update period error:', error)
            } else {
              const { error } = await supabase.from('school_periods').insert(payload)
              if (error) console.error('Insert period error:', error)
            }
          }
          setDeletedIdsByType(prev => ({ ...prev, [typeKey]: [] }))
          await loadPeriods()
          setSavedByType(prev => ({ ...prev, [typeKey]: true }))
          setTimeout(() => setSavedByType(prev => ({ ...prev, [typeKey]: false })), 2000)
        } finally {
          setSavingByType(prev => ({ ...prev, [typeKey]: false }))
        }
      },
    }
  }

  // Spec day CRUD (reusable for vakanties + studiedagen)
  function makeSpecHandlers(list, setList, delIds, setDelIds, setSaving, setSaved) {
    return {
      add: () => setList(l => [...l, { _key: `new_${Date.now()}`, name: '', date_from: '', date_to: '' }]),
      upd: (key, f, v) => setList(l => l.map(r => r._key === key ? { ...r, [f]: v } : r)),
      del: (key) => {
        const row = list.find(r => r._key === key)
        if (row?.id) setDelIds(d => [...d, row.id])
        setList(l => l.filter(r => r._key !== key))
      },
      save: async (type) => {
        setSaving(true)
        let mislukt = false
        for (const id of delIds) {
          const { error } = await supabase.from('spec_days').delete().eq('id', id)
          if (error) mislukt = true
        }
        for (const row of list) {
          if (!row.name) continue
          const payload = { school_id: schoolId, school_year_id: activeYearId, type, name: row.name, date_from: row.date_from || null, date_to: row.date_to || null }
          const { error } = row.id
            ? await supabase.from('spec_days').update(payload).eq('id', row.id)
            : await supabase.from('spec_days').insert(payload)
          if (error) mislukt = true
        }
        // Niet opgeslagen: de ingevulde regels blijven staan in plaats van te verdwijnen
        if (mislukt) {
          setSaving(false)
          alert('Opslaan is niet gelukt. Mogelijk heb je hier geen rechten voor. Probeer het opnieuw.')
          return
        }
        setDelIds([])
        const { data } = await supabase.from('spec_days').select('*')
          .eq('school_id', schoolId).eq('school_year_id', activeYearId).eq('type', type).order('date_from')
        setList((data ?? []).map(r => ({ ...r, _key: r.id })))
        setSaving(false); setSaved(true); setTimeout(() => setSaved(false), 2000)
      },
    }
  }

  const vakH = makeSpecHandlers(vakanties, setVakanties, deletedVakIds, setDeletedVakIds, setSavingVak, setSavedVak)
  const stuH = makeSpecHandlers(studiedagen, setStudiedagen, deletedStuIds, setDeletedStuIds, setSavingStu, setSavedStu)
  const twH  = makeSpecHandlers(toetsweken, setToetsweken, deletedTwIds, setDeletedTwIds, setSavingTw, setSavedTw)

  // ── Render ──

  function SpecDayList({ list, handlers, saveFn, saving, saved, type }) {
    return (
      <>
        {list.map(row => (
          <div key={row._key} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: 10, marginBottom: 10, alignItems: 'end' }}>
            <Field label="Naam">
              <TextInput value={row.name} onChange={v => handlers.upd(row._key, 'name', v)} placeholder={type === 'vakantie' ? 'Kerstvakantie' : type === 'toetsweek' ? 'Toetsweek 1' : 'Studiedag'} />
            </Field>
            <Field label="Van">
              <TextInput type="date" value={row.date_from ?? ''} onChange={v => handlers.upd(row._key, 'date_from', v)} />
            </Field>
            <Field label="Tot">
              <TextInput type="date" value={row.date_to ?? ''} onChange={v => handlers.upd(row._key, 'date_to', v)} />
            </Field>
            <button type="button" onClick={() => handlers.del(row._key)}
              style={{ background: 'none', border: 'none', color: '#c00', cursor: 'pointer', fontSize: 18, paddingBottom: 2 }}><Icoon naam="prullenbak" /></button>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
          <Btn variant="secondary" onClick={handlers.add}>+ Toevoegen</Btn>
          <Btn onClick={() => saveFn(type)} disabled={saving}>{saving ? 'Opslaan…' : saved ? '✓ Opgeslagen' : 'Opslaan'}</Btn>
        </div>
      </>
    )
  }

  return (
    <div>
      {/* ── School naam + logo ── */}
      <Section title="School">
        {!canEditOrg ? (
          <>
            <Field label="Naam van de school" note="Alleen de schoolbeheerder kan naam en logo wijzigen.">
              <div style={{ fontSize: 14, color: '#333' }}>{naam || '—'}</div>
            </Field>
            {logoPreview && (
              <Field label="Logo">
                <img src={logoPreview} alt="logo"
                  style={{ height: 56, maxWidth: 140, objectFit: 'contain', borderRadius: 6, border: '1px solid #E7E4DE', padding: 4 }}
                  onError={e => (e.target.style.display = 'none')} />
              </Field>
            )}
          </>
        ) : (<>
        <Field label="Naam van de school">
          <TextInput value={naam} onChange={setNaam} placeholder="Bijv. Parmant Topsportschool" />
        </Field>

        <Field label="Logo" note="Aanbevolen: PNG of SVG, min. 100×100 px">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            {logoPreview && (
              <img src={logoPreview} alt="logo"
                style={{ height: 56, maxWidth: 140, objectFit: 'contain', borderRadius: 6, border: '1px solid #E7E4DE', padding: 4 }}
                onError={e => (e.target.style.display = 'none')} />
            )}
            <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }}
              onChange={e => {
                const f = e.target.files?.[0]; if (!f) return
                setLogoFile(f); setLogoPreview(URL.createObjectURL(f))
              }} />
            <Btn variant="secondary" onClick={() => fileRef.current.click()}>
              {logoPreview ? 'Ander logo kiezen' : 'Logo uploaden'}
            </Btn>
            {logoPreview && (
              <Btn variant="danger" onClick={() => { setLogoFile(null); setLogoPreview(null) }}>Wissen</Btn>
            )}
          </div>
        </Field>

        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <Btn onClick={saveSchool} disabled={savingSchool}>{savingSchool ? 'Opslaan…' : savedSchool ? '✓ Opgeslagen' : 'Opslaan'}</Btn>
        </div>
        </>)}
      </Section>

      {/* ── Vakkenkiezer ── */}
      <Section title="Vakkenkiezer">
        <p style={{ margin: '0 0 14px', fontSize: 13, color: '#77756F' }}>
          Geef aan welke vakken jouw school aanbiedt.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          {[...SUBJECT_LIST, ...Object.keys(subjectRows).filter(c => !SUBJECT_LIST.includes(c)).sort()].map(code => {
            const row      = subjectRows[code]
            const active   = row?.enabled === true
            const isCustom = !!row?.is_custom
            const saving   = savingSubject === code
            return (
              <div key={code} style={{ position: 'relative' }}>
                <button
                  type="button"
                  onClick={() => toggleSubject(code)}
                  disabled={saving}
                  style={{
                    padding: isCustom ? '7px 24px 7px 14px' : '7px 14px',
                    borderRadius: 100, fontSize: 13, fontWeight: 700,
                    cursor: saving ? 'default' : 'pointer', fontFamily: 'inherit',
                    border: active ? '1.5px solid #2D82B5' : '1.5px solid #E7E4DE',
                    background: active ? '#E5EFF6' : '#F7F6F3',
                    color: active ? '#2D82B5' : '#777',
                    opacity: saving ? 0.6 : 1,
                  }}
                >
                  {code}
                </button>
                {isCustom && (
                  <button
                    type="button"
                    onClick={() => deleteCustomSubject(code)}
                    title="Vak verwijderen"
                    style={{
                      position: 'absolute', top: 3, right: 6,
                      background: 'none', border: 'none', color: '#A8A59F',
                      cursor: 'pointer', fontSize: 11, padding: 0, lineHeight: 1,
                    }}
                  ><Icoon naam="sluit" /></button>
                )}
              </div>
            )
          })}

          {addingSubject ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                autoFocus
                value={newSubjectCode}
                onChange={e => setNewSubjectCode(e.target.value.toUpperCase())}
                onKeyDown={e => {
                  if (e.key === 'Enter') addCustomSubject()
                  if (e.key === 'Escape') { setAddingSubject(false); setNewSubjectCode('') }
                }}
                placeholder="Afk."
                maxLength={8}
                style={{
                  width: 70, padding: '7px 10px', borderRadius: 100,
                  border: '1.5px solid #2D82B5', fontSize: 13, fontWeight: 700,
                  fontFamily: 'inherit', outline: 'none', textAlign: 'center',
                }}
              />
              <button type="button" onClick={addCustomSubject}
                style={{ background: 'none', border: 'none', color: '#1A7A4A', cursor: 'pointer', fontSize: 18 }}>✓</button>
              <button type="button" onClick={() => { setAddingSubject(false); setNewSubjectCode('') }}
                style={{ background: 'none', border: 'none', color: '#A8A59F', cursor: 'pointer', fontSize: 18 }}><Icoon naam="sluit" /></button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAddingSubject(true)}
              title="Eigen vak toevoegen"
              style={{
                width: 32, height: 32, borderRadius: '50%',
                border: '1.5px dashed #2D82B5', background: '#fff',
                color: '#2D82B5', fontSize: 18, fontWeight: 700, lineHeight: 1,
                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontFamily: 'inherit',
              }}
            >
              +
            </button>
          )}
        </div>
      </Section>

      {/* ── PTA's per leerjaar ── */}
      <Section title="PTA's">
        <PtaBeheer schoolId={schoolId} />
      </Section>

      {/* ── Toetslokaal: aantal plekken ── */}
      <Section title="Toetslokaal">
        <ToetslokaalInstelling schoolId={schoolId} />
      </Section>

      {/* ── Schooljaar switcher ── */}
      <Section title="Klasscherm">
        <KlasschermInstelling />
      </Section>

      <Section title="Zermelo">
        <ZermeloInstelling />
      </Section>

      <Section title="Schooljaar">
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: 18 }}>
          <div style={{ flex: 1, minWidth: 180 }}>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#555', marginBottom: 5 }}>Actief schooljaar</label>
            <select
              value={activeYearId ?? ''}
              onChange={e => switchYear(e.target.value)}
              style={{
                width: '100%', padding: '9px 12px', border: '1.5px solid #E7E4DE',
                borderRadius: 8, fontSize: 14, fontFamily: 'inherit', background: '#F7F6F3',
              }}
            >
              {schoolYears.length === 0 && <option value="">— geen schooljaar —</option>}
              {schoolYears.map(y => <option key={y.id} value={y.id}>{y.label}</option>)}
            </select>
          </div>
          <Btn variant="ghost" onClick={() => setShowNewYear(v => !v)}>+ Nieuw schooljaar</Btn>
        </div>

        {showNewYear && (
          <div style={{ background: '#F7F6F3', border: '1.5px solid #E7E4DE', borderRadius: 10, padding: '16px 18px', marginBottom: 18 }}>
            <p style={{ margin: '0 0 12px', fontWeight: 700, fontSize: 14 }}>Nieuw schooljaar aanmaken</p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, marginBottom: 12 }}>
              <Field label="Label (bijv. 2026/2027)">
                <TextInput value={newLabel} onChange={setNewLabel} placeholder="2026/2027" />
              </Field>
              <Field label="Startdatum">
                <TextInput type="date" value={newFrom} onChange={setNewFrom} />
              </Field>
              <Field label="Einddatum">
                <TextInput type="date" value={newTo} onChange={setNewTo} />
              </Field>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Btn onClick={handleCreateYear} disabled={!newLabel || creatingYear}>{creatingYear ? 'Aanmaken…' : 'Aanmaken'}</Btn>
              <Btn variant="secondary" onClick={() => setShowNewYear(false)}>Annuleren</Btn>
            </div>
          </div>
        )}

        {activeYear && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
              <Field label="Label">
                <TextInput value={yearLabel} onChange={setYearLabel} placeholder="2025/2026" />
              </Field>
              <Field label="Startdatum">
                <TextInput type="date" value={yearFrom} onChange={setYearFrom} />
              </Field>
              <Field label="Einddatum">
                <TextInput type="date" value={yearTo} onChange={setYearTo} />
              </Field>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <Btn onClick={saveYear} disabled={savingYear}>{savingYear ? 'Opslaan…' : savedYear ? '✓ Opgeslagen' : 'Opslaan'}</Btn>
            </div>
          </>
        )}
      </Section>

      {/* ── Schoolperiodes ── */}
      {activeYearId && (() => {
        const H = periodHandlersFor(periodSubTab)
        const activeTypeName = periodSubTab === 'regulier'
          ? 'Regulier'
          : (periodTypes.find(t => t.id === periodSubTab)?.name || 'Periode')
        const tabStyle = active => ({
          padding: '8px 18px', border: 'none', background: 'none',
          fontFamily: 'inherit', fontSize: 13, fontWeight: 600, cursor: 'pointer',
          color: active ? '#2D82B5' : '#777',
          borderBottom: active ? '2.5px solid #2D82B5' : '2.5px solid transparent',
          marginBottom: -1.5, transition: 'color .15s', whiteSpace: 'nowrap',
        })
        return (
          <Section title="Schoolperiodes">
            {/* Sub-tab bar: Regulier + eigen periodetypes + plusje */}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 0, marginBottom: 20, borderBottom: '1.5px solid #E7E4DE' }}>
              <button type="button" onClick={() => setPeriodSubTab('regulier')} style={tabStyle(periodSubTab === 'regulier')}>
                Regulier
              </button>
              {periodTypes.map(t => (
                <button key={t.id} type="button" onClick={() => setPeriodSubTab(t.id)} style={tabStyle(periodSubTab === t.id)}>
                  {t.name}
                </button>
              ))}
              {addingPeriodType ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px' }}>
                  <input
                    autoFocus
                    value={newPeriodTypeName}
                    onChange={e => setNewPeriodTypeName(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') addPeriodType()
                      if (e.key === 'Escape') { setAddingPeriodType(false); setNewPeriodTypeName('') }
                    }}
                    placeholder="Naam periodetype"
                    style={{
                      padding: '6px 10px', borderRadius: 6, border: '1.5px solid #E7E4DE',
                      fontSize: 13, fontFamily: 'inherit', outline: 'none', width: 150,
                    }}
                  />
                  <button type="button" onClick={addPeriodType}
                    style={{ background: 'none', border: 'none', color: '#1A7A4A', cursor: 'pointer', fontSize: 17 }}>✓</button>
                  <button type="button" onClick={() => { setAddingPeriodType(false); setNewPeriodTypeName('') }}
                    style={{ background: 'none', border: 'none', color: '#A8A59F', cursor: 'pointer', fontSize: 17 }}><Icoon naam="sluit" /></button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setAddingPeriodType(true)}
                  title="Eigen periodetype toevoegen"
                  style={{
                    width: 26, height: 26, borderRadius: '50%', marginLeft: 6, marginBottom: 6,
                    border: '1.5px dashed #2D82B5', background: '#fff', color: '#2D82B5',
                    fontSize: 15, fontWeight: 700, lineHeight: 1, cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'inherit',
                  }}
                >
                  +
                </button>
              )}
            </div>

            {/* Eigen periodetype: naam bewerken + verwijderen */}
            {periodSubTab !== 'regulier' && (
              <div style={{ background: '#F7F6F3', border: '1.5px solid #E7E4DE', borderRadius: 8, padding: '12px 14px', marginBottom: 18 }}>
                <Field label="Naam van dit periodetype">
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <div style={{ flex: 1, minWidth: 160 }}>
                      <TextInput value={editingTypeName} onChange={setEditingTypeName} placeholder="bijv. VEL" />
                    </div>
                    <Btn onClick={saveTypeName} disabled={savingTypeName}>
                      {savingTypeName ? 'Opslaan…' : savedTypeName ? '✓ Opgeslagen' : 'Naam opslaan'}
                    </Btn>
                    <Btn variant="danger" onClick={() => deletePeriodType(periodSubTab)}>Type verwijderen</Btn>
                  </div>
                </Field>
              </div>
            )}

            {/* Period rows */}
            {H.list.map(row => (
              <div key={row._key} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: 10, marginBottom: 10, alignItems: 'end' }}>
                <Field label="Naam">
                  <TextInput value={row.name} onChange={v => H.upd(row._key, 'name', v)}
                    placeholder={periodSubTab === 'regulier' ? 'Periode 1' : `${activeTypeName} 1.1`} />
                </Field>
                <Field label="Van">
                  <TextInput type="date" value={row.date_from ?? ''} onChange={v => H.upd(row._key, 'date_from', v)} />
                </Field>
                <Field label="Tot">
                  <TextInput type="date" value={row.date_to ?? ''} onChange={v => H.upd(row._key, 'date_to', v)} />
                </Field>
                <button type="button" onClick={() => H.del(row._key)}
                  style={{ background: 'none', border: 'none', color: '#c00', cursor: 'pointer', fontSize: 18, paddingBottom: 2 }}><Icoon naam="prullenbak" /></button>
              </div>
            ))}

            <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
              <Btn variant="secondary" onClick={H.add}>+ Periode toevoegen</Btn>
              <Btn onClick={H.save} disabled={H.saving}>
                {H.saving ? 'Opslaan…' : H.saved ? '✓ Opgeslagen' : 'Opslaan'}
              </Btn>
            </div>
          </Section>
        )
      })()}

      {/* ── Vakanties ── */}
      {activeYearId && (
        <Section title="Vakanties">
          <SpecDayList list={vakanties} handlers={vakH} saveFn={vakH.save} saving={savingVak} saved={savedVak} type="vakantie" />
        </Section>
      )}

      {/* ── Studiedagen ── */}
      {activeYearId && (
        <Section title="Studiedagen">
          <SpecDayList list={studiedagen} handlers={stuH} saveFn={stuH.save} saving={savingStu} saved={savedStu} type="studiedag" />
        </Section>
      )}

      {/* ── Toetsweken: de planner toont de naam op elke dag van de toetsweek ── */}
      {activeYearId && (
        <Section title="Toetsweken">
          <SpecDayList list={toetsweken} handlers={twH} saveFn={twH.save} saving={savingTw} saved={savedTw} type="toetsweek" />
        </Section>
      )}

      {/* ── Toetsen: de toetslengtes voor het toetsvenster in de planner ── */}
      <Section title="Toetsen">
        <ToetsLengtes schoolId={schoolId} />
      </Section>
    </div>
  )
}

// ─── Rollen tab ───────────────────────────────────────────────────────────────
// Functies, rechten en de mensen per functie (zie components/RollenBeheer).
function RollenTab() {
  return <RollenBeheer />
}

export default function Instellingen() {
  const [activeTab, setActiveTab] = useState(0)
  const { userRole } = useAuth()
  const magRollen = ['admin', 'superadmin'].includes(userRole?.role)
  const tabs = magRollen ? TABS : TABS.slice(0, 1)

  return (
    <div style={{ minHeight: '100vh', background: '#F7F6F3', fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif" }}>
      <AppBar product="plan_it" backTo="/" />

      {/* Tab bar */}
      <div style={{
        background: '#fff', borderBottom: '1.5px solid #E7E4DE',
        display: 'flex', padding: '0 24px',
      }}>
        {tabs.map((tab, i) => (
          <button key={tab} type="button" onClick={() => setActiveTab(i)} style={{
            padding: '14px 20px', border: 'none', background: 'none',
            fontFamily: 'inherit', fontSize: 14, fontWeight: 600, cursor: 'pointer',
            color: activeTab === i ? '#2D82B5' : '#777',
            borderBottom: activeTab === i ? '2.5px solid #2D82B5' : '2.5px solid transparent',
            transition: 'color .15s',
          }}>{tab}</button>
        ))}
      </div>

      {/* Tab content */}
      <div style={{ maxWidth: 820, margin: '0 auto', padding: '28px 24px' }}>
        {activeTab === 0 && <SchoolTab />}
        {activeTab === 1 && magRollen && <RollenTab />}
      </div>
    </div>
  )
}
