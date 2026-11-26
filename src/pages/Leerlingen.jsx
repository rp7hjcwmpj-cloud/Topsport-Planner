import { useState, useEffect, useRef } from 'react'
import { supabase, api } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { useSchoolYear } from '../contexts/SchoolYearContext'
import AppBar from '../components/AppBar'
import { SCHOOL_SLOTS } from '../lib/slots'
import { ONDERWIJSSOORTEN } from '../lib/leerling'
import Icoon from '../components/Icoon'

// ── PWS (v16: onafhankelijke kleuren per bol) ──────────────────────────────────
const PWS_DOT_COLORS = { r: '#DC3545', o: '#FD7E14', g: '#28A745' }
const PWS_DOT_LABELS = ['Start', 'Onderweg', 'Op de helft', 'Bijna klaar', 'Klaar']

function normalizePwsStr(v) {
  if (typeof v === 'string' && v.length === 5 && /^[rog]{5}$/.test(v)) return v
  return 'rrrrr'
}

function cycleDot(dots, idx) {
  const chars = Array.from(normalizePwsStr(dots))
  const CYCLE = { r: 'o', o: 'g', g: 'r' }
  chars[idx] = CYCLE[chars[idx]] ?? 'o'
  return chars.join('')
}

const DAYS_SHORT = ['Ma', 'Di', 'Wo', 'Do', 'Vr']

// Rooster status kleuren
const STATUS_CFG = {
  aanwezig: { bg: '#ECFDF5', border: '#22C55E', text: '#15803D', label: 'Aanwezig' },
  afwezig:  { bg: '#FEF2F2', border: '#EF4444', text: '#B91C1C', label: 'Afwezig'  },
  rust:     { bg: '#EFF6FF', border: '#3B82F6', text: '#1D4ED8', label: 'Rust'      },
}
const STATUS_CYCLE = [null, 'aanwezig', 'afwezig', 'rust']

const EMPTY_STUDENT_FORM = { name: '', email: '', onderwijssoort: '', klass: '', year: '', sport: '', club: '', team: '', pws_active: true, pws_status: 'rrrrr', period_type_id: null, vakken: [], vakken_per_periode: {} }
const EMPTY_CLASS_FORM   = { name: '' }

// ── Ouders: meekijken met een code (ouders hebben geen schoolaccount) ──────────
function OudersModal({ student, onClose }) {
  const [code, setCode]     = useState(null)
  const [bezig, setBezig]   = useState(false)
  const [error, setError]   = useState(null)
  const [klaar, setKlaar]   = useState(null)

  const maak = async (wissen = false) => {
    setBezig(true); setError(null); setKlaar(null)
    const r = await api('beheer', { body: { action: 'ouder_code', studentId: student.id, wissen } })
    setBezig(false)
    if (r.error) { setError(r.error.message); return }
    setCode(r.code)
    if (wissen) setKlaar('De ouder-code is ingetrokken; de oude code werkt niet meer.')
  }

  return (
    <div style={S.overlay} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div style={{ ...S.modalBox, maxWidth: 460 }}>
        <h2 style={S.modalTitle}><Icoon naam="ouders" /> Ouders — {student.name}</h2>
        <p style={{ margin: '-16px 0 20px', fontSize: 13, color: '#77756F' }}>
          Ouders kijken mee met een code. Op het inlogscherm kiezen ze &ldquo;Ik ben ouder&rdquo; en vullen
          de code in; ze zien dan alleen de planning en het huiswerk van {student.name}.
          Een nieuwe code maakt de vorige ongeldig.
        </p>
        {code && (
          <div style={{ ...S.ouderRow, marginBottom: 16, justifyContent: 'center' }}>
            <span style={{ fontFamily: "'Geist Mono', monospace", fontSize: 22, fontWeight: 700, letterSpacing: 2 }}>{code}</span>
          </div>
        )}
        {code && <p style={{ fontSize: 12, color: '#77756F', margin: '0 0 12px' }}>Geef deze code door aan de ouders. Hij wordt maar één keer getoond.</p>}
        {error && <p style={S.errorMsg}>{error}</p>}
        {klaar && <p style={{ fontSize: 13, color: '#2E7D32', fontWeight: 600 }}>{klaar}</p>}
        <div style={S.modalFooter}>
          <button style={S.btnCancel} onClick={() => maak(true)} disabled={bezig}>Code intrekken</button>
          <button style={S.btnCancel} onClick={onClose}>Sluiten</button>
          <button style={S.btnSave} onClick={() => maak(false)} disabled={bezig}>
            {bezig ? 'Bezig…' : <><Icoon naam="sleutel" kleur="currentColor" /> Nieuwe code maken</>}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Account modal — leerling een eigen login geven (uitnodiging per e-mail) ──
function AccountModal({ student, schoolId, onClose }) {
  const [account, setAccount] = useState(null)   // user_roles-rij leerling, of null
  const [loading, setLoading] = useState(true)
  const [email, setEmail]     = useState(student.email ?? '')
  const [sending, setSending] = useState(false)
  const [error, setError]     = useState(null)
  const [klaar, setKlaar]     = useState(null)
  const [bevestig, setBevestig] = useState(false)

  const load = () => {
    setLoading(true)
    supabase.rpc('beheer_leden', { p_org: schoolId, p_product: 'plan_it' }).then(({ data }) => {
      setAccount((data || []).find(r => r.role === 'leerling' && r.student_id === student.id) ?? null)
      setLoading(false)
    })
  }
  useEffect(() => { load() }, [student.id])

  const handleInvite = async () => {
    if (!email.trim()) { setError('Vul een e-mailadres in.'); return }
    setSending(true); setError(null); setKlaar(null)
    const { data, error: err } = await supabase.functions.invoke('beheer-rollen', {
      body: {
        action: 'invite', organizationId: schoolId, product: 'plan_it', role: 'leerling',
        email: email.trim(), naam: student.name, studentId: student.id,
      },
    })
    setSending(false)
    if (err || data?.error) {
      setError(data?.error || err?.message || 'Koppelen is mislukt.')
      return
    }
    setKlaar(`${student.name} kan nu inloggen met Microsoft (${email.trim()}).`)
    load()
  }

  const handleIntrekken = async () => {
    await supabase.functions.invoke('beheer-rollen', { body: { action: 'remove', userRoleId: account.id } })
    setBevestig(false)
    load()
  }

  return (
    <div style={S.overlay} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div style={{ ...S.modalBox, maxWidth: 460 }}>
        <h2 style={S.modalTitle}><Icoon naam="sleutel" /> Account — {student.name}</h2>
        <p style={{ margin: '-16px 0 20px', fontSize: 13, color: '#77756F' }}>
          Met een account logt {student.name} zelf in met het Microsoft-schoolaccount
          en ziet alleen de eigen planning en het eigen huiswerk. Een leerling met een
          e-mailadres bij de gegevens wordt bij de eerste inlog ook vanzelf gekoppeld.
        </p>

        {loading ? (
          <div style={{ padding: '20px 0', color: '#A8A59F', fontSize: 14 }}>Laden…</div>
        ) : account ? (
          <div style={{ ...S.ouderRow, marginBottom: 20 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 14, color: '#1E1F22' }}>{account.email}</div>
              <div style={{ fontSize: 12, color: account.actief ? '#2E7D32' : '#77756F' }}>
                {account.actief ? '✓ heeft al ingelogd' : 'gekoppeld · nog niet ingelogd'}
              </div>
            </div>
            {bevestig ? (
              <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                <button style={{ ...S.btnCancel, padding: '6px 10px', fontSize: 12 }} onClick={() => setBevestig(false)}>Annuleren</button>
                <button style={{ ...S.btnSave, padding: '6px 10px', fontSize: 12, background: '#DC3545' }} onClick={handleIntrekken}>Intrekken</button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexShrink: 0 }}>
                <button style={S.btnIcon} onClick={() => setBevestig(true)} title="Toegang intrekken"><Icoon naam="prullenbak" /></button>
              </div>
            )}
          </div>
        ) : (
          <>
            <label style={S.label}>Microsoft-account (e-mailadres) van de leerling</label>
            <input
              style={S.input}
              type="email"
              placeholder="leerling@school.nl"
              value={email}
              onChange={e => setEmail(e.target.value)}
            />
          </>
        )}

        {error && <p style={S.errorMsg}>{error}</p>}
        {klaar && <p style={{ fontSize: 13, color: '#2E7D32', fontWeight: 600 }}>{klaar}</p>}

        <div style={S.modalFooter}>
          <button style={S.btnCancel} onClick={onClose}>Sluiten</button>
          {!loading && !account && (
            <button style={S.btnSave} onClick={handleInvite} disabled={sending}>
              {sending ? 'Koppelen…' : <><Icoon naam="sleutel" kleur="currentColor" /> Account koppelen</>}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Rooster modal ──────────────────────────────────────────────────────────────
function RoosterModal({ student, schoolVakken, onClose }) {
  // "dayIdx|slotId" → { vak: string|null, status: string|null }
  const [rooster, setRooster]   = useState({})
  const [loading, setLoading]   = useState(true)
  const [saving, setSaving]     = useState(false)

  useEffect(() => {
    supabase
      .from('student_rooster')
      .select('day_of_week, slot_id, vak, status')
      .eq('student_id', student.id)
      .then(({ data }) => {
        const map = {}
        ;(data || []).forEach(r => {
          map[`${r.day_of_week}|${r.slot_id}`] = { vak: r.vak || null, status: r.status || null }
        })
        setRooster(map)
        setLoading(false)
      })
  }, [student.id])

  const cycleStatus = (key) => {
    setRooster(prev => {
      const cur = (prev[key] || {}).status || null
      const next = STATUS_CYCLE[(STATUS_CYCLE.indexOf(cur) + 1) % STATUS_CYCLE.length]
      return { ...prev, [key]: { ...(prev[key] || {}), status: next } }
    })
  }

  const setVak = (key, vak) => {
    setRooster(prev => ({
      ...prev,
      [key]: { ...(prev[key] || {}), vak: vak || null },
    }))
  }

  const handleSave = async () => {
    setSaving(true)
    // Verwijder bestaand rooster
    await supabase.from('student_rooster').delete().eq('student_id', student.id)
    // Sla nieuwe entries op
    const rows = Object.entries(rooster)
      .filter(([, v]) => v.vak || v.status)
      .map(([key, v]) => {
        const [dayStr, slotId] = key.split('|')
        return {
          student_id:  student.id,
          day_of_week: parseInt(dayStr),
          slot_id:     slotId,
          vak:         v.vak    || null,
          status:      v.status || null,
        }
      })
    if (rows.length > 0) {
      await supabase.from('student_rooster').insert(rows)
    }
    setSaving(false)
    onClose()
  }

  return (
    <div style={SR.overlay} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div style={SR.modal}>

        {/* Header */}
        <div style={SR.header}>
          <div>
            <div style={SR.title}><Icoon naam="rooster" /> Lesrooster — {student.name}</div>
            <div style={SR.sub}>
              Kies per lesuur een vak via het menu. Klik op de cel om de status te wisselen.
            </div>
          </div>
          <button style={SR.closeBtn} onClick={onClose}><Icoon naam="sluit" /></button>
        </div>

        {/* Grid */}
        <div style={SR.body}>
          {loading ? (
            <div style={{ padding: 40, textAlign: 'center', color: '#A8A59F' }}>Laden…</div>
          ) : (
            <div style={SR.tableWrap}>
              <table style={SR.table}>
                <thead>
                  <tr>
                    <th style={SR.cornerTh}>Uur</th>
                    {DAYS_SHORT.map(d => <th key={d} style={SR.dayTh}>{d}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {SCHOOL_SLOTS.map(slot => {
                    const isPause = slot.kind === 'pause'
                    return (
                      <tr key={slot.id}>
                        {/* Rijlabel */}
                        <td style={{ ...SR.rowTh, ...(isPause ? SR.pauseTh : {}) }}>
                          <span style={SR.slotLabel}>{slot.label}</span>
                          {!isPause && <span style={SR.slotTime}>{slot.time}</span>}
                        </td>

                        {/* Dag-cellen */}
                        {[0, 1, 2, 3, 4].map(dayIdx => {
                          const key    = `${dayIdx}|${slot.id}`
                          const cell   = rooster[key] || {}
                          const status = cell.status || null
                          const cfg    = status ? STATUS_CFG[status] : null

                          if (isPause) {
                            return <td key={dayIdx} style={SR.pauseCell} />
                          }

                          return (
                            <td
                              key={dayIdx}
                              style={{
                                ...SR.cell,
                                backgroundColor: cfg ? cfg.bg    : '#fff',
                                borderColor:     cfg ? cfg.border : '#EDEBE7',
                              }}
                              onClick={() => cycleStatus(key)}
                            >
                              {/* Vak dropdown — stopPropagation zodat klik geen status wissel triggert */}
                              <select
                                style={{
                                  ...SR.vakSelect,
                                  color: cell.vak ? '#1E1F22' : '#A8A59F',
                                }}
                                value={cell.vak || ''}
                                onChange={e => setVak(key, e.target.value)}
                                onClick={e => e.stopPropagation()}
                              >
                                <option value="">— vak —</option>
                                {(student.vakken && student.vakken.length > 0
                                  ? student.vakken
                                  : schoolVakken
                                ).map(v => (
                                  <option key={v} value={v}>{v}</option>
                                ))}
                              </select>

                              {/* Status chip */}
                              {status && (
                                <div style={{
                                  ...SR.statusChip,
                                  backgroundColor: cfg.border,
                                }}>
                                  {cfg.label}
                                </div>
                              )}

                              {/* Subtiel vak-label als cel een vak heeft */}
                              {cell.vak && (
                                <div style={{
                                  ...SR.vakLabel,
                                  color: cfg ? cfg.text : '#77756F',
                                }}>
                                  les {cell.vak}
                                </div>
                              )}
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer */}
        <div style={SR.footer}>
          <div style={SR.legend}>
            {Object.entries(STATUS_CFG).map(([k, c]) => (
              <div key={k} style={SR.legendItem}>
                <div style={{ ...SR.legendDot, backgroundColor: c.border }} />
                <span>{c.label}</span>
              </div>
            ))}
            <span style={{ color: '#A8A59F', fontSize: 11 }}>· klik cel om status te wisselen</span>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button style={S.btnCancel} onClick={onClose}>Annuleren</button>
            <button style={S.btnSave} onClick={handleSave} disabled={saving}>
              {saving ? 'Opslaan…' : 'Opslaan'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Leerlingen tab ─────────────────────────────────────────────────────────────
function LeerlingenTab({ schoolId }) {
  const { userRole } = useAuth()
  const magVerwijderen = ['admin', 'superadmin'].includes(userRole?.role)
  const [students, setStudents]   = useState([])
  const [search, setSearch]       = useState('')
  const [loading, setLoading]     = useState(true)
  const [modal, setModal]         = useState(null)   // null | 'add' | student-obj
  const [form, setForm]           = useState(EMPTY_STUDENT_FORM)
  const [saving, setSaving]       = useState(false)
  const [error, setError]         = useState(null)
  const [confirmId, setConfirmId] = useState(null)
  const [sortKey, setSortKey]     = useState('name')
  const [sortDir, setSortDir]     = useState('asc')
  const [roosterStudent, setRoosterStudent] = useState(null)  // student obj | null
  const [oudersStudent, setOudersStudent]   = useState(null)  // student obj | null
  const [accountStudent, setAccountStudent] = useState(null)  // student obj | null
  const searchRef = useRef(null)

  const [availableClasses, setAvailableClasses]   = useState([])
  const [schoolVakken, setSchoolVakken]           = useState([])
  const [periodTypes, setPeriodTypes]             = useState([]) // eigen periodetypes uit Instellingen
  const [periodes, setPeriodes]                   = useState([]) // periodes van het actieve schooljaar
  const { activeYearId } = useSchoolYear()

  useEffect(() => {
    if (!schoolId) return
    supabase.from('classes').select('id, name').eq('school_id', schoolId).order('name')
      .then(({ data }) => setAvailableClasses(data || []))
    // Vakken die de school heeft aangevinkt bij Instellingen → Vakkenkiezer
    supabase.from('school_subjects').select('code').eq('school_id', schoolId).eq('enabled', true).order('code')
      .then(({ data }) => setSchoolVakken((data || []).map(r => r.code)))
    // Periodetypes die de school heeft aangemaakt bij Instellingen → Schoolperiodes
    supabase.from('school_period_types').select('id, name').eq('school_id', schoolId).order('created_at')
      .then(({ data }) => setPeriodTypes(data || []))
  }, [schoolId])

  // Periodes van het actieve schooljaar (per periodestructuur), voor "vakken per periode"
  useEffect(() => {
    if (!schoolId || !activeYearId) { setPeriodes([]); return }
    supabase.from('school_periods').select('id, name, date_from, date_to, period_type_id')
      .eq('school_id', schoolId).eq('school_year_id', activeYearId).order('date_from')
      .then(({ data }) => setPeriodes(data || []))
  }, [schoolId, activeYearId])

  const loadStudents = async () => {
    if (!schoolId) return
    setLoading(true)
    const { data } = await supabase
      .from('students')
      .select('id, name, email, onderwijssoort, klass, year, sport, club, team, pws_active, pws_status, period_type_id, vakken, vakken_per_periode, created_at')
      .eq('school_id', schoolId)
      
      .order('name')
    setStudents(data || [])
    setLoading(false)
  }

  useEffect(() => { loadStudents() }, [schoolId])

  const toggleSort = (key) => {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortKey(key); setSortDir('asc') }
  }

  const sorted = [...students]
    .filter(s => s.name.toLowerCase().includes(search.toLowerCase()) ||
                 (s.klass || '').toLowerCase().includes(search.toLowerCase()) ||
                 (s.onderwijssoort || '').toLowerCase().includes(search.toLowerCase()) ||
                 (s.sport || '').toLowerCase().includes(search.toLowerCase()) ||
                 (s.club || '').toLowerCase().includes(search.toLowerCase()) ||
                 (s.team || '').toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => {
      const va = (a[sortKey] ?? '').toString().toLowerCase()
      const vb = (b[sortKey] ?? '').toString().toLowerCase()
      return sortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va)
    })

  const openAdd  = () => { setForm(EMPTY_STUDENT_FORM); setError(null); setModal('add') }
  // Periodes van de gekozen periodestructuur, op datum
  const periodesVanType = form.period_type_id ? periodes.filter(p => p.period_type_id === form.period_type_id) : []
  const datumKort = (iso) => { const [j, m, d] = iso.split('-').map(Number); return new Date(j, m - 1, d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }) }
  // Een vak aan- of uitzetten voor één periode. Volgt de leerling in een periode
  // weer alle vakken, dan vervalt de aparte lijst voor die periode.
  const wisselPeriodeVak = (periodeId, vak) => setForm(f => {
    const alle = f.vakken || []
    const nu = f.vakken_per_periode?.[periodeId] ?? alle
    const nieuw = nu.includes(vak) ? nu.filter(v => v !== vak) : alle.filter(v => v === vak || nu.includes(v))
    const per = { ...(f.vakken_per_periode || {}) }
    if (nieuw.length === alle.length) delete per[periodeId]; else per[periodeId] = nieuw
    return { ...f, vakken_per_periode: per }
  })

  const openEdit = (s) => {
    setForm({ name: s.name, email: s.email || '', onderwijssoort: s.onderwijssoort || '', klass: s.klass || '', year: s.year || '', sport: s.sport || '', club: s.club || '', team: s.team || '', pws_active: s.pws_active !== false, pws_status: normalizePwsStr(s.pws_status), period_type_id: s.period_type_id ?? null, vakken: s.vakken || [], vakken_per_periode: s.vakken_per_periode || {} })
    setError(null); setModal(s)
  }

  const handleSave = async () => {
    if (!form.name.trim()) { setError('Naam is verplicht.'); return }
    setSaving(true); setError(null)
    const payload = {
      name: form.name.trim(), email: form.email.trim() || null,
      onderwijssoort: form.onderwijssoort || null,
      klass: form.klass || null,
      year: form.year ? parseInt(form.year) : null,
      sport: form.sport.trim() || null,
      club: form.club.trim() || null,
      team: form.team.trim() || null,
      pws_active: !!form.pws_active,
      pws_status: form.pws_status || null,
      period_type_id: form.period_type_id || null,
      vakken: form.vakken || [],
      // Alleen bij een eigen periodestructuur, en alleen vakken die de leerling ook echt heeft
      vakken_per_periode: form.period_type_id
        ? Object.fromEntries(Object.entries(form.vakken_per_periode || {})
            .map(([pid, lijst]) => [pid, lijst.filter(v => (form.vakken || []).includes(v))]))
        : {},
      school_id: schoolId,
    }
    let err
    if (modal === 'add') {
      ;({ error: err } = await supabase.from('students').insert(payload))
    } else {
      ;({ error: err } = await supabase.from('students').update(payload).eq('id', modal.id))
    }
    setSaving(false)
    if (err) { setError(err.message); return }
    setModal(null); loadStudents()
  }

  const handleDelete = async (id) => {
    const { error: err } = await supabase.from('students').delete().eq('id', id)
    if (!err) { setConfirmId(null); loadStudents() }
  }

  const SortArrow = ({ k }) => {
    if (sortKey !== k) return <span style={S.sortArrowInactive}>↕</span>
    return <span style={S.sortArrow}>{sortDir === 'asc' ? '↑' : '↓'}</span>
  }

  return (
    <>
      <div style={S.subHeader}>
        <p style={S.subtitle}>{students.length} leerling{students.length !== 1 ? 'en' : ''}</p>
        <div style={S.headerRight}>
          <input ref={searchRef} style={S.search} placeholder="Zoek op naam, klas of sport…"
            value={search} onChange={e => setSearch(e.target.value)} />
          <button style={S.btnAdd} onClick={openAdd}>+ Leerling toevoegen</button>
        </div>
      </div>

      {loading ? (
        <div style={S.loading}>Laden…</div>
      ) : sorted.length === 0 ? (
        <div style={S.empty}>
          {search ? 'Geen leerlingen gevonden.' : 'Nog geen leerlingen. Voeg er een toe via de knop rechtsboven.'}
        </div>
      ) : (
        <div style={S.tableWrap}>
          <table style={S.table}>
            <thead>
              <tr>
                {[['name','Naam'],['onderwijssoort','Onderwijssoort'],['klass','Klas'],['year','Leerjaar'],['sport','Sport'],['pws_status','PWS']].map(([k, label]) => (
                  <th key={k} style={S.th} onClick={() => toggleSort(k)}>
                    {label} <SortArrow k={k} />
                  </th>
                ))}
                <th style={{ ...S.th, cursor: 'default' }}>Vakken</th>
                <th style={{ ...S.th, width: 120 }}></th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((s, i) => (
                <tr key={s.id} style={{ ...S.tr, background: i % 2 === 0 ? '#fff' : '#fafafa' }}>
                  <td style={{ ...S.td, fontWeight: 600 }}>{s.name}</td>
                  <td style={S.td}>{s.onderwijssoort || '—'}</td>
                  <td style={S.td}>{s.klass || '—'}</td>
                  <td style={S.td}>{s.year || '—'}</td>
                  <td style={S.td}>
                    {s.sport || '—'}
                    {(s.club || s.team) && (
                      <div style={{ fontSize: 12, color: '#77756F' }}>{[s.club, s.team].filter(Boolean).join(' · ')}</div>
                    )}
                  </td>
                  <td style={S.td}>
                    {s.pws_active === false
                      ? <span style={{ color: '#ccc' }}>—</span>
                      : <PwsDots value={normalizePwsStr(s.pws_status)} />}
                  </td>
                  <td style={{ ...S.td, maxWidth: 260 }}>
                    {(s.vakken || []).length === 0 ? (
                      <span style={{ color: '#ccc' }}>—</span>
                    ) : (
                      <div style={S.vakkenRow}>
                        {(s.vakken || []).map(v => (
                          <span key={v} style={S.vakBadge}>{v}</span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td style={{ ...S.td, textAlign: 'right' }}>
                    <button
                      style={{ ...S.btnIcon, title: 'Lesrooster beheren' }}
                      onClick={() => setRoosterStudent(s)}
                      title="Lesrooster"
                    ><Icoon naam="rooster" /></button>
                    <button style={S.btnIcon} onClick={() => setAccountStudent(s)} title="Account van de leerling"><Icoon naam="sleutel" /></button>
                    <button style={S.btnIcon} onClick={() => setOudersStudent(s)} title="Ouders"><Icoon naam="ouders" /></button>
                    <button style={S.btnIcon} onClick={() => openEdit(s)}><Icoon naam="potlood" /></button>
                    {/* Leerlingen verwijderen: alleen de beheerder (en superadmin) */}
                    {magVerwijderen && <button style={S.btnIcon} onClick={() => setConfirmId(s.id)}><Icoon naam="prullenbak" /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Rooster modal */}
      {roosterStudent && (
        <RoosterModal
          student={roosterStudent}
          schoolVakken={schoolVakken}
          onClose={() => setRoosterStudent(null)}
        />
      )}

      {/* Ouders modal */}
      {accountStudent && (
        <AccountModal
          student={accountStudent}
          schoolId={schoolId}
          onClose={() => setAccountStudent(null)}
        />
      )}

      {oudersStudent && (
        <OudersModal
          student={oudersStudent}
          schoolId={schoolId}
          onClose={() => setOudersStudent(null)}
        />
      )}

      {/* Add / Edit modal */}
      {modal && (
        <div style={S.overlay} onClick={e => { if (e.target === e.currentTarget) setModal(null) }}>
          <div style={S.modalBox}>
            <h2 style={S.modalTitle}>{modal === 'add' ? 'Leerling toevoegen' : 'Leerling bewerken'}</h2>

            <label style={S.label}>Naam *</label>
            <input style={S.input} value={form.name}
              onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
              placeholder="Voor- en achternaam" autoFocus />

            <label style={S.label}>E-mailadres</label>
            <input style={S.input} type="email" value={form.email}
              onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
              placeholder="leerling@school.nl" />

            {/* Eerst de onderwijssoort, dan de klas, dan het leerjaar */}
            <div style={S.row2}>
              <div style={{ flex: 1.3 }}>
                <label style={S.label}>Onderwijssoort</label>
                <select style={S.input} value={form.onderwijssoort}
                  onChange={e => setForm(f => ({ ...f, onderwijssoort: e.target.value }))}>
                  <option value="">— Geen —</option>
                  {[...ONDERWIJSSOORTEN, ...(form.onderwijssoort && !ONDERWIJSSOORTEN.includes(form.onderwijssoort) ? [form.onderwijssoort] : [])]
                    .map(o => <option key={o} value={o}>{o}</option>)}
                </select>
              </div>
              <div style={{ flex: 1.3 }}>
                <label style={S.label}>Klas</label>
                <select style={S.input} value={form.klass}
                  onChange={e => setForm(f => ({ ...f, klass: e.target.value }))}>
                  <option value="">— Geen klas —</option>
                  {availableClasses.map(c => (
                    <option key={c.id} value={c.name}>{c.name}</option>
                  ))}
                  {form.klass && !availableClasses.some(c => c.name === form.klass) && (
                    <option value={form.klass}>{form.klass}</option>
                  )}
                </select>
              </div>
              <div style={{ flex: 1 }}>
                <label style={S.label}>Leerjaar</label>
                <input style={S.input} type="number" min="1" max="6" value={form.year}
                  onChange={e => setForm(f => ({ ...f, year: e.target.value }))}
                  placeholder="bijv. 4" />
              </div>
            </div>

            <label style={S.label}>Sport</label>
            <input style={S.input} value={form.sport}
              onChange={e => setForm(f => ({ ...f, sport: e.target.value }))}
              placeholder="bijv. Zwemmen" />

            {/* Club en team bij de sport, naast elkaar */}
            <div style={{ display: 'flex', gap: 12 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <label style={S.label}>Club</label>
                <input style={S.input} value={form.club} maxLength={80}
                  onChange={e => setForm(f => ({ ...f, club: e.target.value }))}
                  placeholder="bijv. PSV" />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <label style={S.label}>Team</label>
                <input style={S.input} value={form.team} maxLength={80}
                  onChange={e => setForm(f => ({ ...f, team: e.target.value }))}
                  placeholder="bijv. O17" />
              </div>
            </div>

            <label style={S.label}>PWS</label>
            <label style={S.pwsActiveRow}>
              <input type="checkbox" checked={form.pws_active}
                onChange={e => setForm(f => ({ ...f, pws_active: e.target.checked }))}
                style={{ accentColor: '#2D82B5' }} />
              <span>Leerling is bezig met een PWS</span>
            </label>

            {form.pws_active && (
            <div style={S.pwsDotsRow}>
              {Array.from({ length: 5 }).map((_, idx) => {
                const pwsStr   = normalizePwsStr(form.pws_status)
                const char     = pwsStr[idx] ?? 'r'
                const dotColor = PWS_DOT_COLORS[char] ?? '#DC3545'
                return (
                  <button key={idx} type="button"
                    onClick={() => setForm(f => ({ ...f, pws_status: cycleDot(f.pws_status, idx) }))}
                    style={S.pwsDotBtn}>
                    <div style={{
                      width: 20, height: 20, borderRadius: '50%', margin: '0 auto 5px',
                      backgroundColor: dotColor,
                      transition: 'background .15s',
                    }} />
                    <span style={{ fontSize: 10, color: '#555', fontWeight: 600, whiteSpace: 'nowrap' }}>
                      {PWS_DOT_LABELS[idx]}
                    </span>
                  </button>
                )
              })}
            </div>
            )}

            <label style={S.label}>Periodestructuur</label>
            <div style={S.pwsRow}>
              {[
                { key: null, label: 'Regulier' },
                ...periodTypes.map(t => ({ key: t.id, label: t.name })),
              ].map(({ key, label }) => (
                <button key={key ?? 'regulier'} onClick={() => setForm(f => ({ ...f, period_type_id: key }))}
                  style={{
                    ...S.pwsBtn,
                    ...((form.period_type_id ?? null) === key
                      ? { background: '#E5EFF6', color: '#2D82B5', borderColor: '#2D82B5', fontWeight: 700, borderWidth: 2 }
                      : {})
                  }}>
                  {label}
                </button>
              ))}
            </div>

            <label style={S.label}>Vakken</label>
            {schoolVakken.length === 0 && (
              <p style={{ fontSize: 12, color: '#A8A59F', margin: '2px 0 0' }}>
                Nog geen vakken aangevinkt bij Instellingen → School → Vakkenkiezer.
              </p>
            )}
            <div style={S.vakGrid}>
              {schoolVakken.map(vak => {
                const active = (form.vakken || []).includes(vak)
                return (
                  <button
                    key={vak}
                    type="button"
                    onClick={() => setForm(f => ({
                      ...f,
                      vakken: active
                        ? (f.vakken || []).filter(v => v !== vak)
                        : [...(f.vakken || []), vak],
                    }))}
                    style={{
                      ...S.vakChip,
                      ...(active ? S.vakChipActive : {}),
                    }}
                  >
                    {vak}
                  </button>
                )
              })}
            </div>

            {/* Vakken per periode — alleen bij een eigen periodestructuur (zoals VEL).
                Bij Regulier volgt de leerling elke periode alle vakken. */}
            {form.period_type_id && (
              <>
                <label style={S.label}>Vakken per periode</label>
                {(form.vakken || []).length === 0 ? (
                  <p style={S.periodeHint}>Kies hierboven eerst de vakken van de leerling.</p>
                ) : periodesVanType.length === 0 ? (
                  <p style={S.periodeHint}>
                    Voor deze periodestructuur zijn dit schooljaar nog geen periodes ingevuld
                    (Instellingen → School → Schoolperiodes).
                  </p>
                ) : (
                  <>
                    <p style={S.periodeHint}>Klik een vak uit als de leerling dat in die periode niet volgt.</p>
                    {periodesVanType.map(p => {
                      const gekozen = form.vakken_per_periode?.[p.id] ?? form.vakken
                      return (
                        <div key={p.id} style={S.periodeRij}>
                          <div style={S.periodeNaam}>
                            {p.name}
                            {p.date_from && p.date_to && (
                              <span style={S.periodeDatum}> {datumKort(p.date_from)} – {datumKort(p.date_to)}</span>
                            )}
                          </div>
                          <div style={{ ...S.vakGrid, marginTop: 4 }}>
                            {form.vakken.map(vak => {
                              const aan = gekozen.includes(vak)
                              return (
                                <button key={vak} type="button" onClick={() => wisselPeriodeVak(p.id, vak)}
                                  aria-pressed={aan} style={{ ...S.vakChip, ...S.vakChipKlein, ...(aan ? S.vakChipActive : {}) }}>
                                  {vak}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )
                    })}
                  </>
                )}
              </>
            )}

            {error && <p style={S.errorMsg}>{error}</p>}

            <div style={S.modalFooter}>
              <button style={S.btnCancel} onClick={() => setModal(null)}>Annuleren</button>
              <button style={S.btnSave} onClick={handleSave} disabled={saving}>
                {saving ? 'Opslaan…' : 'Opslaan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirm */}
      {confirmId && (
        <div style={S.overlay} onClick={e => { if (e.target === e.currentTarget) setConfirmId(null) }}>
          <div style={{ ...S.modalBox, maxWidth: 380 }}>
            <h2 style={S.modalTitle}>Leerling verwijderen</h2>
            <p style={{ margin: '0 0 24px', color: '#444' }}>
              Weet je zeker dat je deze leerling wilt verwijderen? Alle planning- en aanwezigheidsdata gaat ook verloren.
            </p>
            <div style={S.modalFooter}>
              <button style={S.btnCancel} onClick={() => setConfirmId(null)}>Annuleren</button>
              <button style={{ ...S.btnSave, background: '#DC3545' }}
                onClick={() => handleDelete(confirmId)}>Verwijderen</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

// ── PWS dot display component ──────────────────────────────────────────────────
function PwsDots({ value, size = 10 }) {
  const pwsStr = normalizePwsStr(value)
  return (
    <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
      {Array.from({ length: 5 }).map((_, idx) => {
        const char = pwsStr[idx] ?? 'r'
        return (
          <div key={idx} title={PWS_DOT_LABELS[idx]} style={{
            width: size, height: size, borderRadius: '50%',
            backgroundColor: PWS_DOT_COLORS[char] ?? '#DC3545',
            flexShrink: 0,
          }} />
        )
      })}
    </div>
  )
}

// ── Klassen tab ────────────────────────────────────────────────────────────────
function KlassenTab({ schoolId }) {
  const [classes, setClasses]       = useState([])
  const [loading, setLoading]       = useState(true)
  const [modal, setModal]           = useState(null)
  const [form, setForm]             = useState(EMPTY_CLASS_FORM)
  const [saving, setSaving]         = useState(false)
  const [error, setError]           = useState(null)
  const [confirmId, setConfirmId]   = useState(null)

  const [staffOptions, setStaffOptions]     = useState([])
  const [selectedMembers, setSelectedMembers] = useState([])
  const [expandedId, setExpandedId]         = useState(null)
  const [classMembers, setClassMembers]     = useState({})

  const loadClasses = async () => {
    if (!schoolId) return
    setLoading(true)
    const { data } = await supabase
      .from('classes')
      .select('id, name, created_at')
      .eq('school_id', schoolId)
      
      .order('name')
    setClasses(data || [])
    setLoading(false)
  }

  const loadStaff = async () => {
    if (!schoolId) return
    const { data } = await supabase.rpc('beheer_leden', { p_org: schoolId, p_product: 'plan_it' })
    setStaffOptions((data || []).filter(r => ['coordinator', 'coach'].includes(r.role)))
  }

  const loadClassMembers = async (classId) => {
    const { data } = await supabase
      .from('class_members')
      .select('user_role_id')
      .eq('class_id', classId)
    const perId = Object.fromEntries(staffOptions.map(s => [s.id, s]))
    setClassMembers(prev => ({ ...prev, [classId]: (data || []).map(r => perId[r.user_role_id]).filter(Boolean) }))
  }

  useEffect(() => { loadClasses(); loadStaff() }, [schoolId])

  const toggleExpand = async (classId) => {
    if (expandedId === classId) { setExpandedId(null); return }
    setExpandedId(classId)
    if (!classMembers[classId]) await loadClassMembers(classId)
  }

  const openAdd = () => {
    setForm(EMPTY_CLASS_FORM)
    setSelectedMembers([])
    setError(null)
    setModal('add')
  }

  const openEdit = async (cls) => {
    setForm({ name: cls.name })
    setError(null)
    const { data } = await supabase
      .from('class_members')
      .select('user_role_id')
      .eq('class_id', cls.id)
    setSelectedMembers((data || []).map(r => r.user_role_id))
    setModal(cls)
  }

  const toggleMember = (id) => {
    setSelectedMembers(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    )
  }

  const handleSave = async () => {
    if (!form.name.trim()) { setError('Naam is verplicht.'); return }
    setSaving(true); setError(null)

    let classId
    if (modal === 'add') {
      const { data, error: err } = await supabase
        .from('classes')
        .insert({ name: form.name.trim(), school_id: schoolId })
        .select('id').single()
      if (err) { setError(err.message); setSaving(false); return }
      classId = data.id
    } else {
      const { error: err } = await supabase
        .from('classes')
        .update({ name: form.name.trim() })
        .eq('id', modal.id)
      if (err) { setError(err.message); setSaving(false); return }
      classId = modal.id
      await supabase.from('class_members').delete().eq('class_id', classId)
    }

    if (selectedMembers.length > 0) {
      await supabase.from('class_members').insert(
        selectedMembers.map(urId => ({ class_id: classId, user_role_id: urId }))
      )
    }

    setSaving(false)
    setModal(null)
    setClassMembers({})
    loadClasses()
  }

  const handleDelete = async (id) => {
    await supabase.from('classes').delete().eq('id', id)
    setConfirmId(null)
    setExpandedId(null)
    setClassMembers(prev => { const n = { ...prev }; delete n[id]; return n })
    loadClasses()
  }

  const staffName = (ur) => ur.naam || ur.email || '—'

  const rolLabel = { coordinator: 'Coördinator', coach: 'Coach' }

  return (
    <>
      <div style={S.subHeader}>
        <p style={S.subtitle}>{classes.length} klas{classes.length !== 1 ? 'sen' : ''}</p>
        <button style={S.btnAdd} onClick={openAdd}>+ Nieuwe klas aanmaken</button>
      </div>

      {loading ? (
        <div style={S.loading}>Laden…</div>
      ) : classes.length === 0 ? (
        <div style={S.empty}>Nog geen klassen. Maak er een aan via de knop rechtsboven.</div>
      ) : (
        <div style={S.classGrid}>
          {classes.map(cls => {
            const isOpen  = expandedId === cls.id
            const members = classMembers[cls.id] || []
            return (
              <div key={cls.id} style={S.classCard}>
                <div style={S.classCardHeader}>
                  <button style={S.classCardName} onClick={() => toggleExpand(cls.id)}>
                    <span style={S.classIcon}><Icoon naam="school" /></span>
                    <span>{cls.name}</span>
                    <span style={{ ...S.chevron, transform: isOpen ? 'rotate(90deg)' : 'none' }}>›</span>
                  </button>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button style={S.btnIcon} onClick={() => openEdit(cls)}><Icoon naam="potlood" /></button>
                    <button style={S.btnIcon} onClick={() => setConfirmId(cls.id)}><Icoon naam="prullenbak" /></button>
                  </div>
                </div>

                {isOpen && (
                  <div style={S.classCardBody}>
                    {members.length === 0 ? (
                      <p style={{ margin: 0, color: '#A8A59F', fontSize: 13 }}>Geen coaches of coördinatoren gekoppeld.</p>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {members.map(m => (
                          <div key={m.id} style={S.memberRow}>
                            <span style={{ ...S.memberRole, ...roleBadge(m.role) }}>{rolLabel[m.role] ?? m.role}</span>
                            <span style={{ fontSize: 14, color: '#222' }}>{staffName(m)}</span>
                            {m.email && <span style={{ fontSize: 12, color: '#A8A59F' }}>{m.email}</span>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Add / Edit modal */}
      {modal && (
        <div style={S.overlay} onClick={e => { if (e.target === e.currentTarget) setModal(null) }}>
          <div style={{ ...S.modalBox, maxWidth: 520 }}>
            <h2 style={S.modalTitle}>{modal === 'add' ? 'Nieuwe klas aanmaken' : 'Klas bewerken'}</h2>

            <label style={S.label}>Naam *</label>
            <input style={S.input} value={form.name}
              onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
              placeholder="bijv. 4H Zwemmen" autoFocus />

            <label style={{ ...S.label, marginTop: 18 }}>Coaches &amp; coördinatoren</label>
            {staffOptions.length === 0 ? (
              <p style={{ fontSize: 13, color: '#A8A59F', margin: '6px 0 0' }}>
                Nog geen coaches of coördinatoren beschikbaar. Voeg ze toe via Instellingen → Rollen.
              </p>
            ) : (
              <div style={S.staffList}>
                {staffOptions.map(ur => {
                  const checked = selectedMembers.includes(ur.id)
                  return (
                    <label key={ur.id} style={{ ...S.staffRow, background: checked ? '#F4F8FB' : '#fafafa', borderColor: checked ? '#2D82B5' : '#e0e0e0' }}>
                      <input type="checkbox" checked={checked} onChange={() => toggleMember(ur.id)}
                        style={{ accentColor: '#2D82B5', marginRight: 10, flexShrink: 0 }} />
                      <span style={{ flex: 1 }}>
                        <span style={{ fontWeight: 600, fontSize: 14 }}>{staffName(ur)}</span>
                        {ur.email && <span style={{ marginLeft: 8, fontSize: 12, color: '#77756F' }}>{ur.email}</span>}
                      </span>
                      <span style={{ ...S.memberRole, ...roleBadge(ur.role), fontSize: 11 }}>{rolLabel[ur.role] ?? ur.role}</span>
                    </label>
                  )
                })}
              </div>
            )}

            {error && <p style={S.errorMsg}>{error}</p>}

            <div style={S.modalFooter}>
              <button style={S.btnCancel} onClick={() => setModal(null)}>Annuleren</button>
              <button style={S.btnSave} onClick={handleSave} disabled={saving}>
                {saving ? 'Opslaan…' : 'Opslaan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirm */}
      {confirmId && (
        <div style={S.overlay} onClick={e => { if (e.target === e.currentTarget) setConfirmId(null) }}>
          <div style={{ ...S.modalBox, maxWidth: 380 }}>
            <h2 style={S.modalTitle}>Klas verwijderen</h2>
            <p style={{ margin: '0 0 24px', color: '#444' }}>
              Weet je zeker dat je deze klas wilt verwijderen? Alle koppelingen met coaches en coördinatoren gaan ook verloren.
            </p>
            <div style={S.modalFooter}>
              <button style={S.btnCancel} onClick={() => setConfirmId(null)}>Annuleren</button>
              <button style={{ ...S.btnSave, background: '#DC3545' }}
                onClick={() => handleDelete(confirmId)}>Verwijderen</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

function roleBadge(role) {
  if (role === 'coordinator') return { background: '#EDE9FE', color: '#5B21B6', borderColor: '#A78BFA' }
  if (role === 'coach')       return { background: '#DBEAFE', color: '#1E40AF', borderColor: '#93C5FD' }
  return { background: '#F3F4F6', color: '#374151', borderColor: '#D1D5DB' }
}

// ── Main page ──────────────────────────────────────────────────────────────────
const TABS = ['Klassen', 'Leerlingen']

// Een ouder schooljaar: de klassen, leerjaren en vakken zoals ze toen zijn
// bewaard (leerling_jaren). Alleen bekijken; de huidige gegevens staan in het
// huidige jaar.
function JaarOverzicht() {
  const { activeYear, huidigJaar, leerlingJaren, terugNaarHuidig } = useSchoolYear()
  const [zoek, setZoek] = useState('')
  const rijen = Object.values(leerlingJaren)
    .filter(r => !zoek || `${r.naam ?? ''} ${r.klass ?? ''}`.toLowerCase().includes(zoek.toLowerCase()))
    .sort((a, b) => String(a.klass ?? '').localeCompare(String(b.klass ?? ''), 'nl', { numeric: true }) || String(a.naam ?? '').localeCompare(String(b.naam ?? ''), 'nl'))
  return (
    <div style={{ background: '#fff', borderRadius: 14, border: '1px solid #E7E4DE', padding: '18px 20px', marginTop: 16 }}>
      <p style={{ margin: '0 0 12px', fontSize: 14, color: '#44423D' }}>
        Klassen en vakken zoals ze zijn bewaard in <b>{activeYear?.label}</b>. Leerlingen aanpassen doe je in het huidige jaar ({huidigJaar?.label}).{' '}
        <button type="button" onClick={terugNaarHuidig} style={{ border: 0, background: 'none', color: '#2D82B5', fontWeight: 600, cursor: 'pointer', padding: 0, fontFamily: 'inherit', fontSize: 14 }}>
          Naar {huidigJaar?.label}
        </button>
      </p>
      {Object.keys(leerlingJaren).length === 0 ? (
        <p style={{ fontSize: 14, color: '#77756F', margin: 0 }}>
          Voor dit jaar zijn nog geen klassen en vakken bewaard. Dat gebeurt bij Instellingen → Schooljaar → "Klassen en vakken bewaren", of vanzelf bij een nieuw jaar.
        </p>
      ) : (
        <>
          <input value={zoek} onChange={e => setZoek(e.target.value)} placeholder="Zoek op naam of klas…" aria-label="Zoeken"
            style={{ padding: '8px 12px', border: '1.5px solid #E7E4DE', borderRadius: 8, fontSize: 14, fontFamily: 'inherit', width: 'min(320px, 100%)', boxSizing: 'border-box', marginBottom: 10 }} />
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
              <thead>
                <tr style={{ textAlign: 'left', color: '#77756F' }}>
                  {['Naam', 'Klas', 'Leerjaar', 'Onderwijssoort', 'Vakken'].map(h => <th key={h} style={{ padding: '6px 8px', borderBottom: '1px solid #E7E4DE', fontWeight: 600 }}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {rijen.map(r => (
                  <tr key={r.id}>
                    <td style={{ padding: '6px 8px', borderBottom: '1px solid #F0EEE9', fontWeight: 600 }}>{r.naam}</td>
                    <td style={{ padding: '6px 8px', borderBottom: '1px solid #F0EEE9' }}>{r.klass ?? '–'}</td>
                    <td style={{ padding: '6px 8px', borderBottom: '1px solid #F0EEE9' }}>{r.year ?? '–'}</td>
                    <td style={{ padding: '6px 8px', borderBottom: '1px solid #F0EEE9' }}>{r.onderwijssoort ?? '–'}</td>
                    <td style={{ padding: '6px 8px', borderBottom: '1px solid #F0EEE9', color: '#55534E' }}>{(Array.isArray(r.vakken) ? r.vakken : []).join(', ') || '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}

export default function Leerlingen() {
  const { effectiveSchoolId: schoolId } = useAuth()
  const [activeTab, setActiveTab] = useState(0)
  const { isHuidig, activeYear } = useSchoolYear()

  return (
    <div style={S.page}>
      <AppBar product="plan_it" backTo="/" />

      <div style={S.content}>
        <div style={S.header}>
          <h1 style={S.title}>Leerlingen &amp; klassen{!isHuidig && activeYear ? ` · ${activeYear.label}` : ''}</h1>
        </div>

        {!isHuidig ? <JaarOverzicht /> : <>

        <div style={S.tabBar}>
          {TABS.map((tab, i) => (
            <button key={tab} onClick={() => setActiveTab(i)} style={{
              ...S.tabBtn,
              color: activeTab === i ? '#2D82B5' : '#777',
              borderBottom: activeTab === i ? '2.5px solid #2D82B5' : '2.5px solid transparent',
            }}>{tab}</button>
          ))}
        </div>

        {activeTab === 0 && <KlassenTab schoolId={schoolId} />}
        {activeTab === 1 && <LeerlingenTab schoolId={schoolId} />}
        </>}
      </div>
    </div>
  )
}

// ── Styles ─────────────────────────────────────────────────────────────────────
const S = {
  page:    { minHeight: '100vh', background: '#F0F2F5', fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif" },
  content: { maxWidth: 1000, margin: '0 auto', padding: '32px 20px' },

  header:  { marginBottom: 0 },
  title:   { margin: '0 0 16px', fontSize: 24, fontWeight: 700, color: '#1E1F22' },

  tabBar: {
    display: 'flex', borderBottom: '2px solid #e0e0e0',
    marginBottom: 24, background: '#fff',
    borderRadius: '10px 10px 0 0', padding: '0 4px',
    boxShadow: '0 1px 4px rgba(0,0,0,.06)',
  },
  tabBtn: {
    padding: '13px 22px', border: 'none', background: 'none',
    fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif", fontSize: 14, fontWeight: 600,
    cursor: 'pointer', transition: 'color .15s',
    marginBottom: '-2px',
  },

  subHeader: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    marginBottom: 16, flexWrap: 'wrap', gap: 10,
  },
  subtitle:   { margin: 0, color: '#77756F', fontSize: 14 },
  headerRight:{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' },

  search: {
    padding: '9px 14px', borderRadius: 8, border: '1.5px solid #ddd',
    fontSize: 14, width: 260, outline: 'none',
  },
  btnAdd: {
    padding: '9px 18px', borderRadius: 8, border: 'none',
    background: '#2D82B5',
    color: '#fff', fontWeight: 700, fontSize: 14, cursor: 'pointer',
    boxShadow: '0 2px 6px rgba(45,130,181,.3)', whiteSpace: 'nowrap',
  },

  loading: { textAlign: 'center', padding: 60, color: '#77756F', fontSize: 16 },
  empty:   { textAlign: 'center', padding: 60, color: '#A8A59F', fontSize: 15, background: '#fff', borderRadius: 12 },

  tableWrap: { background: '#fff', borderRadius: 16, overflow: 'hidden', border: '1px solid #F3D2A6', boxShadow: '0 1px 2px rgba(30,31,34,.04), 0 10px 30px rgba(30,31,34,.05)' },
  table:     { width: '100%', borderCollapse: 'collapse' },
  th: {
    padding: '12px 16px', textAlign: 'left', fontSize: 12, fontWeight: 700,
    color: '#77756F', textTransform: 'uppercase', letterSpacing: '.5px',
    borderBottom: '2px solid #eee', background: '#fafafa', cursor: 'pointer',
    userSelect: 'none', whiteSpace: 'nowrap',
  },
  sortArrow:         { color: '#2D82B5', marginLeft: 4 },
  sortArrowInactive: { color: '#ccc', marginLeft: 4 },
  tr: { transition: 'background .1s' },
  td: { padding: '13px 16px', fontSize: 14, color: '#222', borderBottom: '1px solid #f0f0f0' },

  btnIcon: { background: 'none', border: 'none', cursor: 'pointer', fontSize: 16, padding: '2px 6px', borderRadius: 6 },

  // Classes
  classGrid: { display: 'flex', flexDirection: 'column', gap: 10 },
  classCard: {
    background: '#fff', borderRadius: 16, border: '1px solid #F3D2A6',
    overflow: 'hidden', boxShadow: '0 2px 8px rgba(0,0,0,.05)',
  },
  classCardHeader: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '14px 18px',
  },
  classCardName: {
    display: 'flex', alignItems: 'center', gap: 10, background: 'none',
    border: 'none', cursor: 'pointer', fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
    fontSize: 15, fontWeight: 700, color: '#1E1F22', flex: 1, textAlign: 'left',
  },
  classIcon: { fontSize: 18 },
  chevron: { color: '#2D82B5', fontSize: 20, transition: 'transform .2s', lineHeight: 1 },
  classCardBody: { padding: '0 18px 16px', borderTop: '1px solid #EDEBE7' },

  memberRow: {
    display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0',
    borderBottom: '1px solid #F7F6F3',
  },
  memberRole: {
    display: 'inline-block', padding: '2px 8px', borderRadius: 12,
    fontSize: 11, fontWeight: 700, border: '1px solid transparent', flexShrink: 0,
  },

  staffList: {
    display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8,
    maxHeight: 240, overflowY: 'auto', paddingRight: 2,
  },
  staffRow: {
    display: 'flex', alignItems: 'center', padding: '9px 12px',
    borderRadius: 8, border: '1.5px solid #e0e0e0',
    cursor: 'pointer', transition: 'background .12s, border-color .12s',
  },

  // Modal
  overlay: {
    position: 'fixed', inset: 0, background: 'rgba(0,0,0,.4)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 20,
  },
  modalBox: {
    background: '#fff', borderRadius: 16, border: '1px solid #F3D2A6', padding: 32, width: '100%', maxWidth: 480,
    boxShadow: '0 20px 60px rgba(0,0,0,.25)',
    maxHeight: '90vh', overflowY: 'auto',
  },
  modalTitle: { margin: '0 0 24px', fontSize: 20, fontWeight: 700, color: '#1E1F22' },

  label: { display: 'block', fontSize: 12, fontWeight: 700, color: '#77756F', textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: 6, marginTop: 16 },
  input: {
    width: '100%', padding: '10px 14px', borderRadius: 8, border: '1.5px solid #ddd',
    fontSize: 14, outline: 'none', boxSizing: 'border-box',
  },
  row2: { display: 'flex', gap: 16 },

  pwsActiveRow: {
    display: 'flex', alignItems: 'center', gap: 8, marginTop: 6,
    fontSize: 13, fontWeight: 600, color: '#444', cursor: 'pointer',
  },
  pwsDotsRow: { display: 'flex', gap: 12, marginTop: 10, alignItems: 'flex-start' },
  pwsDotBtn: {
    flex: 1, padding: '8px 4px', borderRadius: 8, border: '1.5px solid #eee',
    background: '#fafafa', cursor: 'pointer', fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
    textAlign: 'center', transition: 'border-color .15s, background .15s',
  },
  pwsRow: { display: 'flex', gap: 8, marginTop: 8 },
  pwsBtn: {
    flex: 1, padding: '9px 0', borderRadius: 8, border: '1.5px solid #ddd',
    background: '#fafafa', color: '#555', fontSize: 13, fontWeight: 600,
    cursor: 'pointer', fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
  },

  // Vakken picker
  vakGrid: { display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  vakChip: {
    padding: '5px 11px', borderRadius: 20, border: '1.5px solid #ddd',
    background: '#f5f5f5', color: '#555', fontSize: 13, fontWeight: 600,
    cursor: 'pointer', fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
    transition: 'background .12s, border-color .12s, color .12s',
  },
  vakChipKlein: { padding: '3px 9px', fontSize: 12 },
  periodeHint: { fontSize: 12, color: '#77756F', margin: '2px 0 6px' },
  periodeRij: { padding: '8px 0', borderBottom: '1px solid #EDEBE7' },
  periodeNaam: { fontSize: 13, fontWeight: 700, color: '#1E1F22' },
  periodeDatum: { fontSize: 12, fontWeight: 400, color: '#A8A59F' },
  vakChipActive: {
    background: '#E5EFF6', color: '#2D82B5', borderColor: '#2D82B5', borderWidth: 2,
  },

  // Vakken in table
  vakkenRow: { display: 'flex', flexWrap: 'wrap', gap: 3 },
  vakBadge: {
    display: 'inline-block', padding: '2px 7px', borderRadius: 20,
    background: '#E5EFF6', color: '#2D82B5', border: '1px solid #D6E6F1',
    fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap',
  },

  errorMsg: { color: '#DC3545', fontSize: 13, margin: '12px 0 0' },

  // Ouders
  ouderRow: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '10px 12px', borderRadius: 10, border: '1.5px solid #eee', background: '#fafafa',
  },

  modalFooter: { display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 28 },
  btnCancel: {
    padding: '10px 20px', borderRadius: 8, border: '1.5px solid #ddd',
    background: '#fff', color: '#555', fontSize: 14, cursor: 'pointer',
    fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
  },
  btnSave: {
    padding: '10px 24px', borderRadius: 8, border: 'none',
    background: '#2D82B5',
    color: '#fff', fontWeight: 700, fontSize: 14, cursor: 'pointer',
    boxShadow: '0 2px 6px rgba(45,130,181,.3)',
    fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
  },
}

// ── Rooster modal styles ───────────────────────────────────────────────────────
const SR = {
  overlay: {
    position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    zIndex: 1100, padding: 20,
  },
  modal: {
    background: '#fff', borderRadius: 16, border: '1px solid #F3D2A6', width: '100%', maxWidth: 780,
    maxHeight: '90vh', display: 'flex', flexDirection: 'column',
    boxShadow: '0 24px 64px rgba(0,0,0,.28)',
    overflow: 'hidden',
  },
  header: {
    display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between',
    gap: 12, padding: '20px 24px 16px', borderBottom: '1.5px solid #F7F6F3',
    flexShrink: 0,
  },
  title: { fontSize: 17, fontWeight: 700, color: '#1E1F22', marginBottom: 4 },
  sub:   { fontSize: 13, color: '#77756F' },
  closeBtn: {
    width: 32, height: 32, borderRadius: 8, border: '1.5px solid #E7E4DE',
    background: '#fff', fontSize: 14, cursor: 'pointer', flexShrink: 0,
    display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#666',
    fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
  },
  body: { flex: 1, overflowY: 'auto', padding: '16px 20px' },

  tableWrap: {
    borderRadius: 10, border: '1.5px solid #E7E4DE', overflow: 'hidden',
  },
  table: {
    width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed',
  },
  cornerTh: {
    padding: '8px 10px', backgroundColor: '#F7F6F3', fontSize: 11,
    fontWeight: 700, color: '#77756F', textTransform: 'uppercase', letterSpacing: '.04em',
    borderBottom: '1.5px solid #E7E4DE', width: 76, textAlign: 'center',
  },
  dayTh: {
    padding: '8px 6px', backgroundColor: '#2D82B5', color: '#fff',
    fontSize: 12, fontWeight: 800, textAlign: 'center',
    borderBottom: '1.5px solid #226A95', borderLeft: '1px solid #226A95',
    letterSpacing: '.04em', textTransform: 'uppercase',
  },
  rowTh: {
    padding: '0 8px', backgroundColor: '#F7F6F3',
    borderBottom: '1px solid #EDEBE7', verticalAlign: 'middle',
    display: 'flex', flexDirection: 'column', justifyContent: 'center',
    height: 52,
  },
  pauseTh: {
    backgroundColor: '#F1EFEB', height: 18,
  },
  slotLabel: { fontSize: 11, fontWeight: 700, color: '#444', display: 'block' },
  slotTime:  { fontSize: 10, color: '#A8A59F', display: 'block', marginTop: 1 },

  cell: {
    height: 52, padding: '4px 6px', border: '1px solid #EDEBE7',
    cursor: 'pointer', verticalAlign: 'top', position: 'relative',
    transition: 'background-color .12s',
    userSelect: 'none',
  },
  pauseCell: {
    height: 18, backgroundColor: '#F1EFEB',
    border: '1px solid #E7E4DE',
  },

  vakSelect: {
    width: '100%', fontSize: 11, fontWeight: 600,
    border: '1px solid #E7E4DE', borderRadius: 5,
    padding: '2px 4px', backgroundColor: 'rgba(255,255,255,0.85)',
    cursor: 'pointer', outline: 'none',
    fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
    marginBottom: 2,
  },
  statusChip: {
    display: 'inline-block', fontSize: 9, fontWeight: 800,
    color: '#fff', padding: '1px 5px', borderRadius: 10,
    textTransform: 'uppercase', letterSpacing: '.04em',
    marginBottom: 1,
  },
  vakLabel: {
    fontSize: 10, fontWeight: 700,
  },

  footer: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    gap: 12, flexWrap: 'wrap', padding: '14px 24px 18px',
    borderTop: '1.5px solid #F7F6F3', flexShrink: 0,
  },
  legend: {
    display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
    fontSize: 12, color: '#555', fontWeight: 600,
  },
  legendItem: { display: 'flex', alignItems: 'center', gap: 5 },
  legendDot: { width: 10, height: 10, borderRadius: '50%', flexShrink: 0 },
}
