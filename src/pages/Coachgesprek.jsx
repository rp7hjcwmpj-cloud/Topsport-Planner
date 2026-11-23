import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import AppBar from '../components/AppBar'
import { klasBalk, klasTekst } from '../lib/leerling'
import { getMonday, addDays, formatDate, getWeekDates, getWeekNumber } from '../lib/slots'
import Icoon from '../components/Icoon'
import { leerlingFilter } from '../lib/toegang'

const WELLBEING_FACES = ['😟', '🙁', '😐', '🙂', '😄']
const VOORTGANG_OPTIES = [
  { key: 'A', label: 'A', title: 'Ik loop achter' },
  { key: 'B', label: 'B', title: 'Ik ben bij' },
  { key: 'V', label: 'V', title: 'Ik loop voor' },
]

function parseLocalDate(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number)
  return new Date(y, m - 1, d)
}

function blankForm(talkDate, vakken) {
  return {
    talkDate,
    wellbeingMe: null,
    wellbeingSport: null,
    wellbeingSchool: null,
    contractMe: '',
    contractSport: '',
    contractSchool: '',
    contractOverig: '',
    vakRows: (vakken || []).map(v => ({ vak: v, status: null, opmerking: '' })),
    generalNote: '',
  }
}

export default function Coachgesprek() {
  const { user, user: gebruiker, userRole, effectiveSchoolId, heeftRecht } = useAuth()
  const canWrite = heeftRecht('coachgesprek')

  const [students, setStudents]       = useState([])
  const [studentId, setStudentId]     = useState(null)
  const [stuSearch, setStuSearch]     = useState('')
  const [showStuList, setShowStuList] = useState(false)

  const [weekStart, setWeekStart] = useState(() => getMonday(new Date()))
  const [talks, setTalks]         = useState([])
  const [loadingTalks, setLoadingTalks] = useState(false)

  const [modalOpen, setModalOpen]     = useState(false)
  const [editingTalk, setEditingTalk] = useState(null)
  const [printTalk, setPrintTalk]     = useState(null)
  const [form, setForm]               = useState(null)
  const [saving, setSaving]           = useState(false)

  // ── Leerlingen laden ───────────────────────────────────────────────────────
  useEffect(() => {
    if (!effectiveSchoolId) return
    supabase.from('students').select('id, name, onderwijssoort, klass, year, sport, vakken')
      .eq('school_id', effectiveSchoolId).order('name')
      .then(async ({ data: alle }) => {
        // Een coördinator ziet hier alleen de gekoppelde klassen en leerlingen
        const mag = await leerlingFilter({ role: userRole?.role, userId: gebruiker?.id, schoolId: effectiveSchoolId })
        const data = (alle ?? []).filter(mag)
        if (data.length) {
          setStudents(data)
          setStudentId(
            userRole.role === 'leerling' && userRole.student_id
              ? userRole.student_id
              : data[0].id,
          )
        }
      })
  }, [effectiveSchoolId])

  // ── Coachgesprekken van de geselecteerde week laden ───────────────────────
  const weekKey = formatDate(weekStart)
  useEffect(() => {
    if (!effectiveSchoolId) return
    setLoadingTalks(true)
    supabase.from('coach_talks')
      .select('*')
      .eq('school_id', effectiveSchoolId)
      .eq('week_key', weekKey)
      .order('created_at', { ascending: false })
      .then(({ data }) => {
        setTalks(data ?? [])
        setLoadingTalks(false)
      })
  }, [effectiveSchoolId, weekKey])

  const selectedStu   = students.find(s => s.id === studentId)
  // Alleen gesprekken van leerlingen die deze gebruiker mag zien (een
  // coördinator is beperkt tot de gekoppelde klassen en leerlingen)
  const zichtbareTalks = talks.filter(t => students.some(s => s.id === t.student_id))
  // Bladeren door de leerlingen, alfabetisch
  const gesorteerdeLeerlingen = [...students].sort((a, b) => a.name.localeCompare(b.name, 'nl', { sensitivity: 'base' }))
  const stuIndex      = gesorteerdeLeerlingen.findIndex(s => s.id === studentId)
  const kanBladeren   = userRole?.role !== 'leerling' && gesorteerdeLeerlingen.length > 1
  const bladerLeerling = (stap) => {
    const volgende = gesorteerdeLeerlingen[stuIndex + stap]
    if (volgende) setStudentId(volgende.id)
  }
  const gevondenLeerlingen = students.filter(s => !stuSearch || s.name.toLowerCase().includes(stuSearch.toLowerCase()))
  const weekNum       = getWeekNumber(weekStart)
  const weekRangeLabel = `${weekStart.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })} – ${addDays(weekStart, 4).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })}`
  const todayStr       = formatDate(new Date())
  const containsToday  = getWeekDates(weekStart).some(d => formatDate(d) === todayStr)
  const defaultTalkDate = containsToday ? todayStr : weekKey

  function nameFor(id) {
    return students.find(s => s.id === id)?.name ?? 'Onbekende leerling'
  }

  function studentFor(id) {
    return students.find(s => s.id === id) ?? null
  }

  // ── Formulier openen ───────────────────────────────────────────────────────
  function openNewForm() {
    if (!selectedStu) return
    setEditingTalk(null)
    setForm(blankForm(defaultTalkDate, selectedStu.vakken))
    setModalOpen(true)
  }

  function openEditForm(talk) {
    const vakken = selectedStu?.id === talk.student_id ? selectedStu.vakken : []
    const base = blankForm(talk.talk_date, vakken)
    const savedRows = talk.subject_results || []
    // Vakken van de leerling tonen; bestaande ingevulde waarden overnemen op vak-naam.
    const vakRows = base.vakRows.length
      ? base.vakRows.map(row => {
          const saved = savedRows.find(r => r.vak === row.vak)
          return saved ? { ...row, status: saved.status ?? null, opmerking: saved.opmerking ?? '' } : row
        })
      : savedRows.map(r => ({ vak: r.vak, status: r.status ?? null, opmerking: r.opmerking ?? '' }))
    setEditingTalk(talk)
    setForm({
      talkDate: talk.talk_date,
      wellbeingMe: talk.wellbeing_me ?? null,
      wellbeingSport: talk.wellbeing_sport ?? null,
      wellbeingSchool: talk.wellbeing_school ?? null,
      contractMe: talk.contract_me ?? '',
      contractSport: talk.contract_sport ?? '',
      contractSchool: talk.contract_school ?? '',
      contractOverig: talk.contract_overig ?? '',
      vakRows,
      generalNote: talk.general_note ?? '',
    })
    setModalOpen(true)
  }

  function closeModal() {
    if (saving) return
    setModalOpen(false)
    setEditingTalk(null)
    setForm(null)
  }

  function setVakRow(idx, patch) {
    setForm(f => ({
      ...f,
      vakRows: f.vakRows.map((row, i) => i === idx ? { ...row, ...patch } : row),
    }))
  }

  // ── Opslaan ────────────────────────────────────────────────────────────────
  async function saveForm() {
    if (!selectedStu || !form) return
    setSaving(true)
    const rowWeekKey = formatDate(getMonday(parseLocalDate(form.talkDate)))
    const coachName  = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Coach'

    const payload = {
      student_id: selectedStu.id,
      school_id: effectiveSchoolId,
      talk_date: form.talkDate,
      week_key: rowWeekKey,
      coach_id: user?.id ?? null,
      coach_name: coachName,
      wellbeing_me: form.wellbeingMe,
      wellbeing_sport: form.wellbeingSport,
      wellbeing_school: form.wellbeingSchool,
      contract_me: form.contractMe || null,
      contract_sport: form.contractSport || null,
      contract_school: form.contractSchool || null,
      contract_overig: form.contractOverig || null,
      subject_results: form.vakRows,
      general_note: form.generalNote || null,
    }

    try {
      if (editingTalk) {
        const { error } = await supabase.from('coach_talks')
          .update({ ...payload, updated_at: new Date().toISOString() })
          .eq('id', editingTalk.id)
        if (error) throw error
      } else {
        const { error } = await supabase.from('coach_talks').insert(payload)
        if (error) throw error
      }
      // Herlaad de week die nu op het scherm staat (kan afwijken van de
      // week van het gesprek als de datum in het formulier is aangepast).
      const { data } = await supabase.from('coach_talks')
        .select('*').eq('school_id', effectiveSchoolId).eq('week_key', weekKey)
        .order('created_at', { ascending: false })
      setTalks(data ?? [])
      setModalOpen(false)
      setEditingTalk(null)
      setForm(null)
    } catch (err) {
      console.error('Coachgesprek opslaan mislukt:', err)
      alert('Er ging iets mis bij het opslaan. Probeer het opnieuw.')
    } finally {
      setSaving(false)
    }
  }

  // ── Verwijderen ────────────────────────────────────────────────────────────
  async function deleteTalk(talk) {
    if (!confirm(`Coachgesprek met ${nameFor(talk.student_id)} verwijderen?`)) return
    const prev = talks
    setTalks(t => t.filter(x => x.id !== talk.id))
    const { error } = await supabase.from('coach_talks').delete().eq('id', talk.id)
    if (error) {
      console.error('Verwijderen mislukt:', error)
      setTalks(prev)
      alert('Verwijderen is mislukt. Probeer het opnieuw.')
    }
  }

  // ── Afdrukken ──────────────────────────────────────────────────────────────
  function printTalkForm(talk) {
    setPrintTalk(talk)
  }

  useEffect(() => {
    if (!printTalk) return
    const timer = setTimeout(() => window.print(), 50)
    const afterPrint = () => setPrintTalk(null)
    window.addEventListener('afterprint', afterPrint)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('afterprint', afterPrint)
    }
  }, [printTalk])

  return (
    <div style={S.page}>
      {/* ══ 1. Schoolbalk ══════════════════════════════════════════════════ */}
      <AppBar product="plan_it" backTo="/" />

      {/* ══ 2. Leerlingenbalk ══════════════════════════════════════════════ */}
      <div style={S.studentBar}>
        <div style={S.studentBarInner}>
          {/* Naam, klas en vakken van de leerling, met pijlen om alfabetisch door de
              leerlingen te bladeren (zelfde opzet als in de planner) */}
          {selectedStu && (
            <div style={S.stuNav}>
              {kanBladeren && (
                <button type="button" onClick={() => bladerLeerling(-1)} disabled={stuIndex <= 0}
                  title={stuIndex > 0 ? `Vorige: ${gesorteerdeLeerlingen[stuIndex - 1].name}` : 'Eerste leerling'}
                  aria-label="Vorige leerling"
                  style={{ ...S.stuPijl, ...(stuIndex <= 0 ? S.stuNavUit : {}) }}>←</button>
              )}
              <div style={S.studentMeta}>
                <div style={S.stuMetaLinks}>
                  <div style={S.stuMetaRow}>
                    <span style={S.stuNameChip}>{selectedStu.name}</span>
                    {klasBalk(selectedStu) && <span style={S.metaChipSmall}>{klasBalk(selectedStu)}</span>}
                  </div>
                  {(selectedStu.vakken || []).length > 0 && (
                    <div style={S.stuMetaRow}>
                      {selectedStu.vakken.map(v => <span key={v} style={S.vakChip}>{v}</span>)}
                    </div>
                  )}
                </div>
                {selectedStu.sport && <span style={S.sportChip}>{selectedStu.sport}</span>}
              </div>
              {kanBladeren && (
                <button type="button" onClick={() => bladerLeerling(1)} disabled={stuIndex >= gesorteerdeLeerlingen.length - 1}
                  title={stuIndex < gesorteerdeLeerlingen.length - 1 ? `Volgende: ${gesorteerdeLeerlingen[stuIndex + 1].name}` : 'Laatste leerling'}
                  aria-label="Volgende leerling"
                  style={{ ...S.stuPijl, ...(stuIndex >= gesorteerdeLeerlingen.length - 1 ? S.stuNavUit : {}) }}>→</button>
              )}
            </div>
          )}

          {userRole?.role !== 'leerling' && (
            <button style={S.leerlingBtn} onClick={() => { setStuSearch(''); setShowStuList(true) }}>
              <Icoon naam="leerling" /> Leerling
            </button>
          )}
        </div>
      </div>

      {/* ══ 3. Weekkiezer ══════════════════════════════════════════════════ */}
      <div style={S.weekBar}>
        <div style={S.weekBarSide} />
        <div style={S.weekPill}>
          <button onClick={() => setWeekStart(d => addDays(d, -7))} title="Vorige week" style={S.weekArrowBtn}>←</button>
          <div style={S.weekCenter}>
            <div style={S.weekNumBadge}>Week {weekNum}</div>
            <div style={S.weekRange}>{weekRangeLabel}</div>
          </div>
          <button onClick={() => setWeekStart(d => addDays(d, 7))} title="Volgende week" style={S.weekArrowBtn}>→</button>
        </div>
        <div style={S.weekBarSide}>
          <button onClick={() => setWeekStart(getMonday(new Date()))} style={S.todayBtn}>Vandaag</button>
        </div>
      </div>

      {/* ══ 4. Twee schermen naast elkaar ═══════════════════════════════════ */}
      <div style={S.columns}>

        {/* ── Linkerscherm: nieuw coachgesprek ── */}
        <div style={S.panel}>
          <div style={S.panelHeader}>
            <span style={S.panelTitle}>Coachformulier</span>
            {canWrite && (
              <button
                onClick={openNewForm}
                disabled={!selectedStu}
                title="Nieuw coachgesprek"
                style={{ ...S.plusBtn, ...(selectedStu ? {} : S.plusBtnDisabled) }}
              >
                +
              </button>
            )}
          </div>
          <div style={S.panelBody}>
            <p style={S.panelHint}>
              {selectedStu
                ? <>Klik op <b>+</b> om een nieuw coachgesprek te starten met <b>{selectedStu.name}</b>.</>
                : 'Selecteer eerst een leerling.'}
            </p>
          </div>
        </div>

        {/* ── Rechterscherm: overzicht van de week ── */}
        <div style={S.panel}>
          <div style={S.panelHeader}>
            <span style={S.panelTitle}>Gesprekken deze week</span>
            <span style={S.panelCount}>{zichtbareTalks.length}</span>
          </div>
          <div style={S.panelBody}>
            {loadingTalks && <div style={S.panelHint}>Laden…</div>}
            {!loadingTalks && zichtbareTalks.length === 0 && (
              <p style={S.panelHint}>Nog geen coachgesprekken deze week.</p>
            )}
            <div style={S.talkList}>
              {zichtbareTalks.map(talk => (
                <div key={talk.id} style={S.talkChip}>
                  <div style={S.talkChipInfo}>
                    <span style={S.talkChipName}>{nameFor(talk.student_id)}</span>
                    <span style={S.talkChipMeta}>
                      {new Date(talk.talk_date).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}
                      {talk.coach_name ? ` · ${talk.coach_name}` : ''}
                    </span>
                  </div>
                  <div style={S.talkChipActions}>
                    <button
                      onClick={() => printTalkForm(talk)}
                      title="Afdrukken"
                      style={S.iconBtn}
                    >
                      <Icoon naam="print" />
                    </button>
                    {canWrite && (
                      <>
                        <button
                          onClick={() => {
                            const stu = students.find(s => s.id === talk.student_id)
                            if (stu) setStudentId(stu.id)
                            openEditForm(talk)
                          }}
                          title="Bewerken"
                          style={S.iconBtn}
                        >
                          <Icoon naam="potlood" />
                        </button>
                        <button
                          onClick={() => deleteTalk(talk)}
                          title="Verwijderen"
                          style={S.iconBtn}
                        >
                          <Icoon naam="prullenbak" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ══ 5. Leerlingenlijst popup ═════════════════════════════════════ */}
      {showStuList && (
        <div style={S.modalOverlay} onClick={() => setShowStuList(false)}>
          <div style={{ ...S.modal, maxWidth: 420 }} onClick={e => e.stopPropagation()}>
            <div style={S.modalHeader}>
              <div style={S.modalTitle}><Icoon naam="leerling" /> Alle leerlingen</div>
              <button style={S.modalClose} onClick={() => setShowStuList(false)}><Icoon naam="sluit" /></button>
            </div>
            {/* Zoeken op naam binnen de lijst */}
            <div style={{ padding: '10px 16px 4px' }}>
              <div style={S.stuSearchWrap}>
                <span style={S.stuSearchIcon}><Icoon naam="zoek" /></span>
                <input style={{ ...S.stuSearchInput, flex: 1, minWidth: 0, width: 'auto' }} placeholder="Zoek leerling…" value={stuSearch}
                  onChange={e => setStuSearch(e.target.value)} aria-label="Zoek leerling" autoFocus />
              </div>
            </div>
            <div style={{ maxHeight: 480, overflowY: 'auto', padding: '8px 0' }}>
              {gevondenLeerlingen.map(s => (
                <div
                  key={s.id}
                  onClick={() => { setStudentId(s.id); setShowStuList(false) }}
                  style={{
                    ...S.stuListItem,
                    background: s.id === studentId ? '#E5EFF6' : 'transparent',
                    borderLeft: s.id === studentId ? '3px solid #2D82B5' : '3px solid transparent',
                  }}
                >
                  <span style={{ fontWeight: 600, fontSize: 15 }}>{s.name}</span>
                  {klasTekst(s) && <span style={{ color: '#A8A59F', fontSize: 12, marginLeft: 8 }}>{klasTekst(s)}</span>}
                  {s.sport && <span style={{ color: '#A8A59F', fontSize: 12, marginLeft: 4 }}>· {s.sport}</span>}
                </div>
              ))}
              {students.length === 0 && (
                <div style={{ padding: '20px 20px', color: '#A8A59F', fontSize: 13 }}>Geen leerlingen gevonden.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ══ 6. Coachformulier popup ═══════════════════════════════════════ */}
      {modalOpen && form && selectedStu && (
        <div style={S.modalOverlay} onClick={closeModal}>
          <div style={{ ...S.modal, maxWidth: 720 }} onClick={e => e.stopPropagation()}>
            <div style={S.modalHeader}>
              <div>
                <div style={S.modalTitle}>Coachgesprek</div>
                <div style={S.modalSub}>
                  {selectedStu.name}{klasTekst(selectedStu) ? ` · ${klasTekst(selectedStu)}` : ''} · Week {getWeekNumber(parseLocalDate(form.talkDate))}
                </div>
              </div>
              <button style={S.modalClose} onClick={closeModal} disabled={saving}><Icoon naam="sluit" /></button>
            </div>

            <div style={{ ...S.modalBody, display: 'block', padding: '20px 24px' }}>

              {/* Header-info */}
              <div style={S.formHeaderGrid}>
                <div style={S.formField}>
                  <label style={S.formLabel}>Naam coachee</label>
                  <div style={S.formReadonly}>{selectedStu.name}</div>
                </div>
                <div style={S.formField}>
                  <label style={S.formLabel}>Klas</label>
                  <div style={S.formReadonly}>{klasTekst(selectedStu) || '—'}</div>
                </div>
                <div style={S.formField}>
                  <label style={S.formLabel}>Datum</label>
                  <input
                    type="date"
                    value={form.talkDate}
                    onChange={e => setForm(f => ({ ...f, talkDate: e.target.value }))}
                    style={S.formInput}
                  />
                </div>
                <div style={S.formField}>
                  <label style={S.formLabel}>Coach</label>
                  <div style={S.formReadonly}>
                    {user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Coach'}
                  </div>
                </div>
              </div>

              {/* Welbevinden */}
              <div style={S.sectionTitle}>Welbevinden</div>
              {[
                ['Hoe gaat het met je?', 'wellbeingMe'],
                ['Hoe gaat het met je sport?', 'wellbeingSport'],
                ['Hoe gaat het op school?', 'wellbeingSchool'],
              ].map(([label, key]) => (
                <div key={key} style={S.wellbeingRow}>
                  <span style={S.wellbeingLabel}>{label}</span>
                  <div style={S.wellbeingFaces}>
                    {WELLBEING_FACES.map((face, i) => {
                      const val = i + 1
                      const active = form[key] === val
                      return (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setForm(f => ({ ...f, [key]: f[key] === val ? null : val }))}
                          style={{ ...S.wellbeingFaceBtn, ...(active ? S.wellbeingFaceBtnActive : {}) }}
                        >
                          {face}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}

              {/* Contract / afspraken */}
              <div style={S.sectionTitle}>Contract / afspraken</div>
              <div style={S.contractGrid}>
                {[
                  ['Hoe gaat het met je?', 'contractMe'],
                  ['Hoe gaat het met je sport?', 'contractSport'],
                  ['Hoe gaat het op school?', 'contractSchool'],
                  ['Overig', 'contractOverig'],
                ].map(([label, key]) => (
                  <div key={key} style={S.formField}>
                    <label style={S.formLabel}>{label}</label>
                    <textarea
                      value={form[key]}
                      onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}
                      style={S.formTextarea}
                      rows={3}
                    />
                  </div>
                ))}
              </div>

              {/* Studievoortgang */}
              <div style={S.sectionTitle}>Tussentijds — studievooruitgang</div>
              <div style={S.voortgangLegend}>A = ik loop achter · B = ik ben bij · V = ik loop voor</div>
              {form.vakRows.length === 0 && (
                <p style={S.panelHint}>Voor deze leerling zijn nog geen vakken ingesteld (Leerlingen → instellingen).</p>
              )}
              {form.vakRows.map((row, idx) => (
                <div key={row.vak} style={S.vakRow}>
                  <span style={S.vakName}>{row.vak}</span>
                  <div style={S.vakOpties}>
                    {VOORTGANG_OPTIES.map(opt => {
                      const active = row.status === opt.key
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          title={opt.title}
                          onClick={() => setVakRow(idx, { status: row.status === opt.key ? null : opt.key })}
                          style={{ ...S.vakOptieBtn, ...(active ? S.vakOptieBtnActive : {}) }}
                        >
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>
                  <input
                    placeholder="Opmerking"
                    value={row.opmerking}
                    onChange={e => setVakRow(idx, { opmerking: e.target.value })}
                    style={S.vakOpmerkingInput}
                  />
                </div>
              ))}

              {/* Opmerkingen algemeen */}
              <div style={S.sectionTitle}>Opmerkingen algemeen</div>
              <textarea
                value={form.generalNote}
                onChange={e => setForm(f => ({ ...f, generalNote: e.target.value }))}
                style={{ ...S.formTextarea, width: '100%' }}
                rows={4}
              />
            </div>

            <div style={S.modalFooter}>
              <div />
              <div style={{ display: 'flex', gap: 8 }}>
                <button style={S.cancelBtn} onClick={closeModal} disabled={saving}>Annuleren</button>
                <button style={S.saveBigBtn} onClick={saveForm} disabled={saving}>
                  {saving ? 'Opslaan…' : 'Opslaan'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ══ 7. Print-uitvoer coachformulier ═════════════════════════════════ */}
      <style>{`
        .coach-print-sheet { display: none; }
        @media print {
          body * { visibility: hidden; }
          .coach-print-sheet, .coach-print-sheet * { visibility: visible; }
          .coach-print-sheet {
            display: block; position: absolute; top: 0; left: 0; width: 100%;
          }
        }
      `}</style>
      {printTalk && (
        <div className="coach-print-sheet">
          <CoachPrintSheet talk={printTalk} student={studentFor(printTalk.student_id)} />
        </div>
      )}
    </div>
  )
}

// ── Printvriendelijke weergave van een opgeslagen coachgesprek ─────────────────
function CoachPrintSheet({ talk, student }) {
  const weekNum = getWeekNumber(parseLocalDate(talk.talk_date))
  const dateLabel = parseLocalDate(talk.talk_date).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })
  const vakRows = talk.subject_results || []

  return (
    <div style={P.page}>
      <h1 style={P.title}>Coachgesprek</h1>

      <div style={P.headerBox}>
        <div>
          <div style={P.headerLabel}>Naam coachee</div>
          <div style={P.headerValue}>{student?.name ?? 'Onbekende leerling'}</div>
        </div>
        <div>
          <div style={P.headerLabel}>Klas</div>
          <div style={P.headerValue}>{klasTekst(student) || '—'}</div>
        </div>
        <div>
          <div style={P.headerLabel}>Datum</div>
          <div style={P.headerValue}>{dateLabel}</div>
        </div>
        <div>
          <div style={P.headerLabel}>Week</div>
          <div style={P.headerValue}>{weekNum}</div>
        </div>
        <div>
          <div style={P.headerLabel}>Coach</div>
          <div style={P.headerValue}>{talk.coach_name || '—'}</div>
        </div>
      </div>

      <h2 style={P.section}>Welbevinden</h2>
      {[
        ['Hoe gaat het met je?', talk.wellbeing_me],
        ['Hoe gaat het met je sport?', talk.wellbeing_sport],
        ['Hoe gaat het op school?', talk.wellbeing_school],
      ].map(([label, score]) => (
        <div key={label} style={P.wellbeingRow}>
          <span>{label}</span>
          <span style={P.wellbeingScore}>{score ? `${WELLBEING_FACES[score - 1]} ${score}/5` : '—'}</span>
        </div>
      ))}

      <h2 style={P.section}>Contract / afspraken</h2>
      <div style={P.contractGrid}>
        {[
          ['Hoe gaat het met je?', talk.contract_me],
          ['Hoe gaat het met je sport?', talk.contract_sport],
          ['Hoe gaat het op school?', talk.contract_school],
          ['Overig', talk.contract_overig],
        ].map(([label, value]) => (
          <div key={label} style={P.contractBox}>
            <div style={P.headerLabel}>{label}</div>
            <div style={P.contractValue}>{value || '—'}</div>
          </div>
        ))}
      </div>

      <h2 style={P.section}>Tussentijds — studievooruitgang</h2>
      <div style={P.voortgangLegend}>A = ik loop achter · B = ik ben bij · V = ik loop voor</div>
      <table style={P.table}>
        <thead>
          <tr>
            <th style={P.th}>Vak</th>
            <th style={P.th}>Voortgang</th>
            <th style={P.th}>Opmerking</th>
          </tr>
        </thead>
        <tbody>
          {vakRows.map(row => (
            <tr key={row.vak}>
              <td style={P.td}>{row.vak}</td>
              <td style={P.td}>{row.status || '—'}</td>
              <td style={P.td}>{row.opmerking || ''}</td>
            </tr>
          ))}
          {vakRows.length === 0 && (
            <tr><td style={P.td} colSpan={3}>—</td></tr>
          )}
        </tbody>
      </table>

      <h2 style={P.section}>Opmerkingen algemeen</h2>
      <div style={P.generalBox}>{talk.general_note || '—'}</div>
    </div>
  )
}

const P = {
  page: { fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif", color: '#1E1F22', padding: 32 },
  title: { fontSize: 22, fontWeight: 800, color: '#2D82B5', margin: '0 0 16px' },
  headerBox: {
    display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 12,
    border: '1.5px solid #ccc', borderRadius: 10, padding: '14px 16px', marginBottom: 20,
  },
  headerLabel: { fontSize: 9, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#77756F' },
  headerValue: { fontSize: 13, fontWeight: 700, marginTop: 2 },
  section: {
    fontSize: 12, fontWeight: 800, color: '#2D82B5', textTransform: 'uppercase',
    letterSpacing: '0.05em', margin: '20px 0 10px',
    paddingBottom: 5, borderBottom: '2px solid #2D82B5',
  },
  wellbeingRow: {
    display: 'flex', justifyContent: 'space-between', fontSize: 13,
    padding: '6px 0', borderBottom: '1px solid #eee',
  },
  wellbeingScore: { fontWeight: 700 },
  contractGrid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 },
  contractBox: { border: '1.5px solid #ccc', borderRadius: 10, padding: '10px 12px', minHeight: 50 },
  contractValue: { fontSize: 12, marginTop: 4, whiteSpace: 'pre-wrap' },
  voortgangLegend: { fontSize: 10, color: '#77756F', marginBottom: 8 },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 12 },
  th: { textAlign: 'left', padding: '6px 8px', borderBottom: '2px solid #1E1F22', fontSize: 10, textTransform: 'uppercase' },
  td: { padding: '6px 8px', borderBottom: '1px solid #eee' },
  generalBox: { border: '1.5px solid #ccc', borderRadius: 10, padding: '12px 14px', minHeight: 60, fontSize: 12, whiteSpace: 'pre-wrap' },
}

const S = {
  page: {
    display: 'flex', flexDirection: 'column', minHeight: '100vh',
    fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
    backgroundColor: '#F7F6F3',
  },

  // Leerlingenbalk
  studentBar: { backgroundColor: '#F7F6F3' },
  studentBarInner: {
    display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap',
    padding: '10px 20px',
  },
  stuSearchWrap: {
    display: 'flex', alignItems: 'center', gap: 6,
    border: '1.5px solid #D9D6D0', borderRadius: 8,
    padding: '5px 10px', backgroundColor: '#fff',
    minWidth: 200,
  },
  stuSearchIcon: { fontSize: 14, flexShrink: 0, color: '#A8A59F' },
  stuSearchInput: {
    border: 'none', outline: 'none', background: 'transparent',
    fontSize: 14, fontWeight: 500, color: '#1E1F22',
    fontFamily: 'inherit', width: 170,
  },
  leerlingBtn: {
    height: 36, padding: '0 14px', borderRadius: 8,
    border: '1.5px solid #D9D6D0', background: '#fff',
    fontSize: 13, fontWeight: 700, cursor: 'pointer', color: '#444',
    display: 'flex', alignItems: 'center', gap: 6,
    fontFamily: 'inherit', flexShrink: 0,
  },
  stuNameChip: {
    fontSize: 15, fontWeight: 800, color: '#fff',
    padding: '4px 12px', borderRadius: 100,
    backgroundColor: '#2D82B5', border: '1.5px solid #226A95',
    letterSpacing: '-0.01em',
  },
  stuListItem: {
    padding: '12px 20px', cursor: 'pointer',
    display: 'flex', alignItems: 'center', flexWrap: 'wrap',
    borderBottom: '1px solid #F7F6F3',
    transition: 'background .1s',
  },
  // Leerlingvak met pijlen, zoals in de planner
  stuNav: { display: 'flex', alignItems: 'center', gap: 8, marginLeft: 8 },
  stuNavUit: { opacity: 0.35, cursor: 'default' },
  stuPijl: {
    width: 32, height: 32, borderRadius: 8,
    border: 'none', backgroundColor: 'rgba(45,130,181,0.10)',
    fontSize: 15, fontWeight: 700, cursor: 'pointer',
    color: '#2D82B5', fontFamily: 'inherit',
    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  studentMeta: {
    display: 'flex', alignItems: 'stretch', gap: 14, padding: '4px 16px',
    background: 'radial-gradient(ellipse closest-side at center, rgba(45,130,181,0.12) 0%, rgba(45,130,181,0.06) 60%, rgba(247,246,243,0) 100%)',
    border: '1.5px solid #D9D6D0', borderRadius: 8,
  },
  stuMetaLinks: { display: 'flex', flexDirection: 'column', gap: 4, justifyContent: 'center' },
  stuMetaRow: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  vakChip: {
    fontSize: 11, fontWeight: 700, padding: '2px 9px', borderRadius: 100,
    backgroundColor: '#fff', color: '#2D82B5', border: '1px solid #D6E6F1',
  },
  sportChip: {
    alignSelf: 'flex-start', fontSize: 11, fontWeight: 700, padding: '2px 9px', borderRadius: 100,
    backgroundColor: '#EAF1FA', color: '#3B6FB0', border: '1px solid #C7D9F0', whiteSpace: 'nowrap',
  },
  metaChipSmall: {
    fontSize: 11, fontWeight: 700, padding: '2px 9px',
    borderRadius: 100, backgroundColor: '#E5EFF6', color: '#2D82B5',
    border: '1px solid #D6E6F1',
  },

  // Weekkiezer — zelfde stijl als de Planner
  weekBar: {
    display: 'flex', alignItems: 'center',
    padding: '10px 20px', backgroundColor: '#F7F6F3',
    gap: 12,
  },
  weekBarSide: { flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'flex-end' },
  weekPill: {
    display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0,
    padding: '6px 10px',
    background: '#2D82B5',
    borderRadius: 12,
    boxShadow: '0 2px 10px rgba(45,130,181,0.25)',
  },
  weekArrowBtn: {
    width: 32, height: 32, borderRadius: 8,
    border: 'none', backgroundColor: 'rgba(255,255,255,0.18)',
    fontSize: 15, fontWeight: 700, cursor: 'pointer',
    color: '#fff', fontFamily: 'inherit',
    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  weekCenter: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, minWidth: 150 },
  weekNumBadge: {
    fontSize: 11, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase',
    color: '#2D82B5', backgroundColor: '#fff', padding: '2px 10px',
    borderRadius: 100, border: '1.5px solid #fff',
  },
  weekRange: { fontSize: 14, fontWeight: 500, color: '#fff' },
  todayBtn: {
    padding: '8px 14px', border: '2px solid #2D82B5', borderRadius: 8,
    backgroundColor: '#2D82B5', color: '#fff',
    fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  },

  // Twee kolommen
  columns: {
    flex: 1, display: 'flex', gap: 20, flexWrap: 'wrap',
    padding: '20px', alignItems: 'flex-start',
  },
  panel: {
    flex: '1 1 380px', minWidth: 320,
    backgroundColor: '#fff', borderRadius: 16,
    border: '1px solid #F3D2A6', boxShadow: '0 1px 2px rgba(30,31,34,.04), 0 10px 30px rgba(30,31,34,.05)',
    overflow: 'hidden',
  },
  panelHeader: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '14px 18px', borderBottom: '1.5px solid #F7F6F3',
    background: 'linear-gradient(135deg, #F4F8FB 0%, #EEF4F9 100%)',
  },
  panelTitle: { fontSize: 15, fontWeight: 800, color: '#1E1F22' },
  panelCount: {
    fontSize: 12, fontWeight: 800, color: '#2D82B5',
    backgroundColor: '#E5EFF6', border: '1px solid #D6E6F1',
    borderRadius: 100, padding: '2px 10px',
  },
  panelBody: { padding: 18 },
  panelHint: { fontSize: 13, color: '#77756F', lineHeight: 1.5, margin: 0 },
  plusBtn: {
    width: 34, height: 34, borderRadius: '50%',
    border: 'none', background: '#2D82B5',
    color: '#fff', fontSize: 20, fontWeight: 700, lineHeight: 1,
    cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
    boxShadow: '0 2px 8px rgba(45,130,181,0.35)',
  },
  plusBtnDisabled: { opacity: 0.4, cursor: 'default', boxShadow: 'none' },

  talkList: { display: 'flex', flexDirection: 'column', gap: 10 },
  talkChip: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    gap: 10, padding: '10px 14px', borderRadius: 100,
    backgroundColor: '#F4F8FB', border: '1.5px solid #D6E6F1',
  },
  talkChipInfo: { display: 'flex', flexDirection: 'column', minWidth: 0 },
  talkChipName: { fontSize: 14, fontWeight: 700, color: '#1E1F22' },
  talkChipMeta: { fontSize: 11, color: '#77756F' },
  talkChipActions: { display: 'flex', gap: 4, flexShrink: 0 },
  iconBtn: {
    width: 28, height: 28, borderRadius: '50%', border: 'none',
    background: '#fff', cursor: 'pointer', fontSize: 13,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  },

  // Modals (leerlingenlijst + coachformulier)
  modalOverlay: {
    position: 'fixed', inset: 0, zIndex: 100,
    backgroundColor: 'rgba(0,0,0,0.45)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    padding: 20,
  },
  modal: {
    border: '1px solid #F3D2A6',
    backgroundColor: '#fff', borderRadius: 16,
    boxShadow: '0 20px 60px rgba(0,0,0,0.25)',
    display: 'flex', flexDirection: 'column',
    maxHeight: '90vh', width: '100%', maxWidth: 680,
  },
  modalHeader: {
    display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between',
    gap: 12, padding: '20px 24px 16px',
    borderBottom: '2px solid #F7F6F3',
  },
  modalTitle: { fontSize: 17, fontWeight: 700, color: '#1E1F22', marginBottom: 4 },
  modalSub: { fontSize: 13, color: '#77756F' },
  modalClose: {
    width: 32, height: 32, borderRadius: 8, flexShrink: 0,
    border: '2px solid #E7E4DE', background: '#fff',
    fontSize: 14, cursor: 'pointer', display: 'flex',
    alignItems: 'center', justifyContent: 'center', color: '#666',
  },
  modalBody: { overflowY: 'auto', flex: 1 },
  modalFooter: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    gap: 12, padding: '14px 24px', borderTop: '2px solid #F7F6F3',
  },
  cancelBtn: {
    padding: '9px 18px', borderRadius: 9, border: '1.5px solid #E7E4DE',
    background: '#fff', fontSize: 13, fontWeight: 700, color: '#444',
    cursor: 'pointer', fontFamily: 'inherit',
  },
  saveBigBtn: {
    padding: '9px 20px', borderRadius: 9, border: 'none',
    background: '#2D82B5',
    color: '#fff', fontSize: 13, fontWeight: 700,
    cursor: 'pointer', fontFamily: 'inherit',
    boxShadow: '0 2px 8px rgba(45,130,181,0.35)',
  },

  // Coachformulier
  formHeaderGrid: {
    display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
    gap: 12, marginBottom: 22,
  },
  formField: { display: 'flex', flexDirection: 'column', gap: 5 },
  formLabel: { fontSize: 10, fontWeight: 800, color: '#77756F', textTransform: 'uppercase', letterSpacing: '0.05em' },
  formReadonly: { fontSize: 14, fontWeight: 700, color: '#1E1F22' },
  formInput: {
    border: '1.5px solid #E7E4DE', borderRadius: 8, padding: '7px 10px',
    fontSize: 14, fontFamily: 'inherit', color: '#1E1F22',
  },
  formTextarea: {
    border: '1.5px solid #E7E4DE', borderRadius: 10, padding: '9px 12px',
    fontSize: 13, fontFamily: 'inherit', color: '#1E1F22', resize: 'vertical', width: '100%',
    boxSizing: 'border-box',
  },
  sectionTitle: {
    fontSize: 12, fontWeight: 800, color: '#2D82B5', textTransform: 'uppercase',
    letterSpacing: '0.05em', margin: '22px 0 12px',
    paddingBottom: 6, borderBottom: '2px solid #D6E6F1',
  },

  wellbeingRow: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 10 },
  wellbeingLabel: { fontSize: 13, color: '#444', flex: 1 },
  wellbeingFaces: { display: 'flex', gap: 4 },
  wellbeingFaceBtn: {
    width: 32, height: 32, borderRadius: '50%', border: '1.5px solid #E7E4DE',
    background: '#fff', fontSize: 15, cursor: 'pointer',
    display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: 0.5,
  },
  wellbeingFaceBtnActive: {
    borderColor: '#2D82B5', background: '#E5EFF6', opacity: 1,
    boxShadow: '0 0 0 2px #F7941D44',
  },

  contractGrid: {
    display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14,
  },

  voortgangLegend: { fontSize: 11, color: '#77756F', marginBottom: 10 },
  vakRow: {
    display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0',
    borderBottom: '1px solid #F7F6F3',
  },
  vakName: { width: 46, fontSize: 13, fontWeight: 800, color: '#1E1F22', flexShrink: 0 },
  vakOpties: { display: 'flex', gap: 4, flexShrink: 0 },
  vakOptieBtn: {
    width: 28, height: 28, borderRadius: 8, border: '1.5px solid #E7E4DE',
    background: '#fff', fontSize: 11, fontWeight: 800, color: '#77756F', cursor: 'pointer',
  },
  vakOptieBtnActive: { borderColor: '#2D82B5', background: '#2D82B5', color: '#fff' },
  vakOpmerkingInput: {
    flex: 1, minWidth: 0, border: '1.5px solid #E7E4DE', borderRadius: 8,
    padding: '6px 10px', fontSize: 12, fontFamily: 'inherit', color: '#1E1F22',
  },
}
