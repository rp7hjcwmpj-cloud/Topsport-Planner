import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { formatDate } from '../lib/slots'
// Lesplanners horen niet bij de weekplanning: geen lessen uit lesplanners
const lesplannersVanLeerling = async () => []
import Icoon from './Icoon'
import { vakKleur } from '../lib/vakKleur'

/**
 * Huiswerk in de planner.
 *
 * useHuiswerk: de huiswerkkaarten van één leerling, met maken, wijzigen,
 * verwijderen, inplannen (slepen naar een uur), terugzetten en lessen uit de
 * lesplanners van de week. Zelfde regels als de vroegere huiswerkplanner:
 * maximaal twee kaarten per uur en geen huiswerk op een toetsuur.
 *
 * HuiswerkBalk: de balk boven de planner met het huiswerk dat nog geen uur
 * heeft, de lessen uit de lesplanners en een knop om zelf een kaart te maken.
 * Alleen wie mag plannen (de leerling zelf) kan slepen en wijzigen; anderen
 * kijken mee.
 */
export function useHuiswerk({ studentId, leerling, schoolId, weekStart, isToets }) {
  const [kaarten, setKaarten] = useState([])
  const [formulier, setFormulier] = useState(null)   // { id?, vak, opmerking }
  const [bezig, setBezig] = useState(false)
  const [lesPlanners, setLesPlanners] = useState([])

  useEffect(() => {
    if (!studentId) { setKaarten([]); return }
    let actief = true
    supabase.from('huiswerk_cards').select('*').eq('student_id', studentId).order('created_at')
      .then(({ data }) => { if (actief) setKaarten(data ?? []) })
    return () => { actief = false }
  }, [studentId])

  useEffect(() => {
    if (!schoolId || !leerling) { setLesPlanners([]); return }
    let actief = true
    lesplannersVanLeerling(schoolId, leerling).then(l => { if (actief) setLesPlanners(l ?? []) })
    return () => { actief = false }
  }, [schoolId, leerling?.id, leerling?.onderwijssoort, leerling?.year])   // eslint-disable-line react-hooks/exhaustive-deps

  const perUur = useMemo(() => {
    const map = {}
    kaarten.forEach(c => { if (c.date && c.slot_id) (map[`${c.date}|${c.slot_id}`] ??= []).push(c) })
    return map
  }, [kaarten])
  const zonderUur = kaarten.filter(c => !c.date || !c.slot_id)

  // Lessen uit de lesplanners van deze week (een les die al een kaart is, staat er niet meer tussen)
  const lesRegels = useMemo(() => {
    const week = formatDate(weekStart)
    const gepland = new Set(kaarten.map(c => c.les_bron).filter(Boolean))
    return lesPlanners.map(p => {
      const w = p.inhoud?.weken?.[week]
      const items = w?.weektaak
        ? [{ bron: `${p.id}|${week}|weektaak`, label: 'Weektaak', item: w.weektaak }]
        : (w?.lessen ?? []).map((les, i) => ({ bron: `${p.id}|${week}|${i + 1}`, label: `Les ${i + 1}`, item: les }))
      return { vak: p.vak, items: items.filter(x => !gepland.has(x.bron)), totaal: items.length }
    }).filter(r => r.totaal > 0)
  }, [lesPlanners, kaarten, weekStart])

  const kanHier = (date, slotId, zonder) => {
    const inUur = (perUur[`${date}|${slotId}`] ?? []).filter(c => c.id !== zonder)
    return inUur.length < 2 && !isToets?.(date, slotId)
  }

  async function bewaar() {
    if (!formulier?.vak.trim() || !studentId) return
    setBezig(true)
    if (formulier.id) {
      const { data, error } = await supabase.from('huiswerk_cards')
        .update({ vak: formulier.vak.trim(), opmerking: formulier.opmerking.trim() || null })
        .eq('id', formulier.id).select().single()
      if (!error && data) { setKaarten(p => p.map(c => c.id === data.id ? data : c)); setFormulier(null) }
    } else {
      const { data: { user } } = await supabase.auth.getUser()
      const { data, error } = await supabase.from('huiswerk_cards')
        .insert({ student_id: studentId, vak: formulier.vak.trim(), opmerking: formulier.opmerking.trim() || null, created_by: user?.id })
        .select().single()
      if (!error && data) { setKaarten(p => [...p, data]); setFormulier(null) }
    }
    setBezig(false)
  }

  async function verwijder(id) {
    if (!window.confirm('Deze huiswerkkaart verwijderen?')) return
    await supabase.from('huiswerk_cards').delete().eq('id', id)
    setKaarten(p => p.filter(c => c.id !== id))
  }

  async function plaats(id, date, slotId) {
    if (!kanHier(date, slotId, id)) return
    const { data, error } = await supabase.from('huiswerk_cards').update({ date, slot_id: slotId }).eq('id', id).select().single()
    if (!error && data) setKaarten(p => p.map(c => c.id === id ? data : c))
  }

  async function terug(id) {
    const { data, error } = await supabase.from('huiswerk_cards').update({ date: null, slot_id: null }).eq('id', id).select().single()
    if (!error && data) setKaarten(p => p.map(c => c.id === id ? data : c))
  }

  async function planLes(bron, date, slotId) {
    const regel = lesRegels.find(r => r.items.some(x => x.bron === bron))
    const les = regel?.items.find(x => x.bron === bron)
    if (!les || !kanHier(date, slotId)) return
    const inhoud = typeof les.item === 'string' ? les.item : (les.item.theorie || les.item.opdrachten || '')
    const { data: { user } } = await supabase.auth.getUser()
    const { data, error } = await supabase.from('huiswerk_cards').insert({
      student_id: studentId, vak: regel.vak, date, slot_id: slotId, created_by: user?.id, les_bron: bron,
      opmerking: `${les.label}${inhoud ? ` – ${inhoud}` : ''}`.slice(0, 300),
    }).select().single()
    if (!error && data) setKaarten(p => [...p, data])
  }

  // Iets is op een uur losgelaten: een bestaande kaart of een les ("les:…")
  const neerzetten = (sleep, date, slotId) => {
    if (!sleep) return
    sleep.startsWith('les:') ? planLes(sleep.slice(4), date, slotId) : plaats(sleep, date, slotId)
  }

  return {
    kaarten, perUur, zonderUur, lesRegels, kanHier,
    formulier, setFormulier, bezig, bewaar, verwijder, terug, neerzetten,
    nieuw: () => setFormulier({ vak: (leerling?.vakken || [])[0] || '', opmerking: '' }),
    wijzig: (c) => setFormulier({ id: c.id, vak: c.vak || '', opmerking: c.opmerking || '' }),
  }
}

// Bolletje in de kleur van het vak; bij aanwijzen de rand in de volle kleur
const kleurBol = (vak, open) => {
  const k = vakKleur(vak)
  return { background: k.bg, borderColor: open ? k.vol : k.rand, color: k.tekst }
}

const lesTekst = (x) => typeof x === 'string' ? x
  : [x.duur ? `${x.duur} min` : null, x.theorie && `Theorie: ${x.theorie}`, x.opdrachten && `Opdrachten: ${x.opdrachten}`,
     x.toets ? `Toets${x.toetsWat ? `: ${x.toetsWat}` : ''}` : null].filter(Boolean).join('\n')

// "EC Hoofdstuk…" — vak + begin van de opmerking
export const kaartLabel = (c) => !c.opmerking ? c.vak : `${c.vak} ${c.opmerking.slice(0, 14)}${c.opmerking.length > 14 ? '…' : ''}`

export default function HuiswerkBalk({ hw, magPlannen, leerling, kolom = false }) {
  const [hover, setHover] = useState(null)       // vak waarvan de lijst open staat
  const [plek, setPlek] = useState(null)         // kolom: waar de lijst zweeft (naast het vak)
  const [sleept, setSleept] = useState(false)

  // Per vak: eigen kaarten zonder uur en lessen uit de lesplanners
  const groepen = useMemo(() => {
    const map = new Map()
    const groep = (vak) => { if (!map.has(vak)) map.set(vak, { vak, kaarten: [], lessen: [] }); return map.get(vak) }
    hw.zonderUur.forEach(c => groep(c.vak || '—').kaarten.push(c))
    hw.lesRegels.forEach(r => r.items.forEach(x => groep(r.vak).lessen.push(x)))
    return [...map.values()].sort((a, b) => a.vak.localeCompare(b.vak, 'nl'))
  }, [hw.zonderUur, hw.lesRegels])
  const totaal = groepen.reduce((n, g) => n + g.kaarten.length + g.lessen.length, 0)

  const begin = (e, waarde) => { e.dataTransfer.setData('text/plain', waarde); setSleept(true) }
  const klaar = () => { setSleept(false); setHover(null) }

  return (
    <div style={kolom ? { ...S.balk, ...K.balk } : S.balk}>
      <div style={kolom ? { ...S.kop, ...K.kop } : S.kop}>
        <div style={kolom ? { ...S.titelRij, ...K.titelRij } : S.titelRij}>
          <span style={S.titelIcoon}><Icoon naam="boeken" kleur="#2D82B5" size={13} /></span>
          {kolom
            ? <span style={K.titelTekst}><span style={{ ...S.titel, fontSize: 12 }}>Huiswerk</span><span style={S.teller}>{totaal}</span></span>
            : <><span style={S.titel}>Huiswerk</span><span style={S.teller}>{totaal}</span></>}
        </div>

        <div style={kolom ? { ...S.groepen, ...K.groepen } : S.groepen}>
          {groepen.map(g => {
            const aantal = g.kaarten.length + g.lessen.length
            const open = hover === g.vak
            return (
              <div key={g.vak} style={S.groepPlek}
                onMouseEnter={e => {
                  if (sleept) return
                  const r = e.currentTarget.getBoundingClientRect()
                  setPlek({ top: Math.min(r.top, window.innerHeight - 260), left: r.right })
                  setHover(g.vak)
                }}
                onMouseLeave={() => !sleept && setHover(null)}>
                <span style={{ ...S.bol, ...(kolom ? K.bol : {}), ...kleurBol(g.vak, open) }}>
                  <b style={kolom ? K.vakNaam : undefined}>{g.vak}</b><span style={{ ...S.bolAantal, background: vakKleur(g.vak).vol }}>{aantal}</span>
                </span>
                {open && (
                  <div style={{ ...S.lijst, ...(kolom && plek ? { ...K.lijst, top: Math.max(8, plek.top), left: plek.left } : {}), ...(sleept ? S.lijstSleept : {}) }}>
                    {g.kaarten.map(c => (
                      <div key={c.id} style={{ ...S.kaart, background: vakKleur(c.vak).bg, borderColor: vakKleur(c.vak).rand, ...(magPlannen ? { cursor: 'grab' } : {}) }} draggable={magPlannen}
                        onDragStart={e => begin(e, c.id)} onDragEnd={klaar} title={c.opmerking || c.vak}>
                        <span style={{ ...S.vak, color: vakKleur(c.vak).tekst }}>{c.vak}</span>
                        {c.opmerking && <span style={S.notitie}>{c.opmerking}</span>}
                        {magPlannen && (
                          <span style={S.acties}>
                            <button type="button" style={S.mini} onClick={() => hw.wijzig(c)} title="Wijzigen" aria-label="Wijzigen"><Icoon naam="potlood" size={12} /></button>
                            <button type="button" style={S.mini} onClick={() => hw.verwijder(c.id)} title="Verwijderen" aria-label="Verwijderen"><Icoon naam="prullenbak" size={12} /></button>
                          </span>
                        )}
                      </div>
                    ))}
                    {g.lessen.map(x => (
                      <div key={x.bron} style={{ ...S.les, borderLeft: `4px solid ${vakKleur(g.vak).vol}`, ...(magPlannen ? { cursor: 'grab' } : {}) }} draggable={magPlannen}
                        onDragStart={e => begin(e, `les:${x.bron}`)} onDragEnd={klaar}
                        title={`${g.vak} · ${x.label}${lesTekst(x.item) ? `\n${lesTekst(x.item)}` : ''}`}>
                        <b>{g.vak}</b> {x.label}
                        {lesTekst(x.item) && <span style={S.lesInhoud}>{lesTekst(x.item).split('\n')[0]}</span>}
                      </div>
                    ))}
                    {magPlannen && <span style={S.tip}>Sleep naar een uur om in te plannen</span>}
                  </div>
                )}
              </div>
            )
          })}
          {totaal === 0 && (
            <span style={S.leeg}>{magPlannen ? 'Alles staat ingepland.' : 'Geen huiswerk zonder uur.'}</span>
          )}
        </div>

        {magPlannen && (
          <button type="button" style={kolom ? { ...S.plus, ...K.plus } : S.plus} onClick={hw.nieuw} title="Huiswerkkaart maken" aria-label="Huiswerkkaart maken">+</button>
        )}
      </div>

      {hw.formulier && (
        <div style={S.overlay} onClick={() => !hw.bezig && hw.setFormulier(null)}>
          <div style={S.modal} onClick={e => e.stopPropagation()}>
            <div style={S.modalKop}>
              <span style={S.modalTitel}>{hw.formulier.id ? 'Huiswerkkaart wijzigen' : 'Huiswerkkaart maken'}</span>
              <button type="button" style={S.sluit} onClick={() => hw.setFormulier(null)} aria-label="Sluiten"><Icoon naam="sluit" /></button>
            </div>
            <label style={S.label}>Vak</label>
            {(leerling?.vakken || []).length > 0 ? (
              <select style={S.input} value={hw.formulier.vak} onChange={e => hw.setFormulier(f => ({ ...f, vak: e.target.value }))}>
                <option value="">— kies vak —</option>
                {leerling.vakken.map(v => <option key={v} value={v}>{v}</option>)}
              </select>
            ) : (
              <input style={S.input} value={hw.formulier.vak} placeholder="bijv. EC"
                onChange={e => hw.setFormulier(f => ({ ...f, vak: e.target.value }))} />
            )}
            <label style={S.label}>Wat moet er gebeuren?</label>
            <textarea style={{ ...S.input, minHeight: 90, resize: 'vertical' }} value={hw.formulier.opmerking}
              placeholder="Bijvoorbeeld: paragraaf 3.2 leren" maxLength={300}
              onChange={e => hw.setFormulier(f => ({ ...f, opmerking: e.target.value }))} />
            <div style={S.knoppen}>
              <button type="button" style={S.annuleer} onClick={() => hw.setFormulier(null)} disabled={hw.bezig}>Annuleren</button>
              <button type="button" style={S.bewaar} onClick={hw.bewaar} disabled={hw.bezig || !hw.formulier.vak.trim()}>
                {hw.bezig ? 'Opslaan…' : 'Opslaan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// Rustige pastelkleuren, zoals het nieuwe dashboard: off-white vlak, witte kaarten, blauw als actiekleur
const S = {
  balk: {
    margin: '4px 0 3px', background: '#FFFFFF', borderRadius: 14, border: '1px solid #F3D2A6',
    boxShadow: '0 1px 2px rgba(30,31,34,.04), 0 6px 18px rgba(30,31,34,.04)', padding: '5px 8px 5px 10px',
    fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif", flexShrink: 0,
    position: 'relative', zIndex: 30,
    // Zo breed als de inhoud, niet over de hele pagina
    width: 'fit-content', maxWidth: '100%', alignSelf: 'flex-end', boxSizing: 'border-box',
  },
  kop: { display: 'flex', alignItems: 'center', gap: 8, minHeight: 26 },
  titelRij: { display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 },
  titelIcoon: { width: 22, height: 22, borderRadius: 7, background: '#E5EFF6', display: 'grid', placeItems: 'center', flexShrink: 0 },
  titel: { fontSize: 13, fontWeight: 700, color: '#1E1F22' },
  teller: { fontSize: 11, fontWeight: 700, color: '#226A95', background: '#E5EFF6', borderRadius: 999, padding: '0 8px' },
  groepen: { flex: '0 1 auto', minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  groepPlek: { position: 'relative' },
  // Bolletje per vak: "DU 3"
  bol: {
    display: 'inline-flex', alignItems: 'center', gap: 5, padding: '2px 4px 2px 10px', borderRadius: 999,
    background: '#FDF1DA', border: '1px solid #F4D79A', fontSize: 12, color: '#8A5605', cursor: 'default',
    transition: 'border-color .15s, background .15s',
  },
  bolAantal: {
    minWidth: 18, height: 18, borderRadius: 999, background: '#F0A00A', color: '#fff', fontSize: 10.5, fontWeight: 800,
    display: 'grid', placeItems: 'center', padding: '0 5px', boxSizing: 'border-box',
  },
  // Lijst met de afzonderlijke lessen en kaarten onder het bolletje
  lijst: {
    position: 'absolute', top: '100%', left: 0, zIndex: 40, marginTop: 0, paddingTop: 6,
    display: 'flex', flexDirection: 'column', gap: 6, width: 260,
  },
  lijstSleept: { opacity: 0.35, pointerEvents: 'none' },
  kaart: {
    position: 'relative', display: 'flex', flexDirection: 'column', gap: 1,
    padding: '7px 52px 7px 10px', borderRadius: 12, background: '#FDF1DA', border: '1px solid #F4D79A',
    boxShadow: '0 6px 18px rgba(30,31,34,.12)',
  },
  vak: { fontSize: 13, fontWeight: 800, color: '#8A5605' },
  notitie: { fontSize: 12, color: '#6E5A35', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  acties: { position: 'absolute', top: 5, right: 5, display: 'flex', gap: 2 },
  mini: {
    width: 22, height: 22, borderRadius: 7, border: 'none', background: 'rgba(255,255,255,.75)', cursor: 'pointer',
    display: 'grid', placeItems: 'center', padding: 0,
  },
  les: {
    display: 'flex', flexDirection: 'column', gap: 1, padding: '7px 10px', borderRadius: 12,
    background: '#FFFFFF', border: '1px solid #E7E4DE', fontSize: 12.5, color: '#1E1F22',
    boxShadow: '0 6px 18px rgba(30,31,34,.12)',
  },
  lesInhoud: { fontSize: 11.5, color: '#77756F', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  tip: {
    alignSelf: 'flex-start', fontSize: 11, color: '#77756F', background: '#FFFFFF', border: '1px solid #E7E4DE',
    borderRadius: 999, padding: '2px 8px',
  },
  plus: {
    width: 24, height: 24, borderRadius: '50%', border: 'none', background: '#2D82B5', color: '#fff',
    fontSize: 16, lineHeight: 1, cursor: 'pointer', display: 'grid', placeItems: 'center', flexShrink: 0,
  },
  leeg: { fontSize: 12, color: '#77756F' },
  overlay: {
    position: 'fixed', inset: 0, zIndex: 200, backgroundColor: 'rgba(30,31,34,0.35)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
  },
  modal: {
    border: '1px solid #F3D2A6',
    width: '100%', maxWidth: 420, background: '#fff', borderRadius: 20, padding: '18px 22px 16px',
    boxShadow: '0 20px 60px rgba(30,31,34,.2)', display: 'flex', flexDirection: 'column', gap: 6,
    fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
  },
  modalKop: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  modalTitel: { fontSize: 17, fontWeight: 800, color: '#1E1F22' },
  sluit: { border: 'none', background: 'none', cursor: 'pointer', color: '#77756F', fontSize: 16 },
  label: { fontSize: 12, fontWeight: 700, color: '#77756F', marginTop: 6 },
  input: {
    padding: '9px 12px', border: '1px solid #E7E4DE', borderRadius: 12, fontSize: 14, fontFamily: 'inherit',
    background: '#F7F6F3', outline: 'none', width: '100%', boxSizing: 'border-box',
  },
  knoppen: { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 },
  annuleer: {
    padding: '8px 16px', borderRadius: 999, border: '1px solid #E7E4DE', background: '#fff',
    fontSize: 13.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
  },
  bewaar: {
    padding: '8px 18px', borderRadius: 999, border: 'none', background: '#2D82B5', color: '#fff',
    fontSize: 13.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  },
}

// Kolom links naast het rooster: titel bovenaan, de vakken onder elkaar,
// de lijst met lessen opent rechts naast het vak.
const K = {
  balk: {
    margin: 0, width: 96, maxWidth: 96, alignSelf: 'flex-start', padding: '8px 6px 10px',
    borderRadius: 14, maxHeight: '100%', overflowY: 'auto', overflowX: 'hidden', boxSizing: 'border-box',
  },
  kop: { flexDirection: 'column', alignItems: 'stretch', gap: 6, flexWrap: 'nowrap' },
  titelRij: { flexDirection: 'column', gap: 3 },
  titelTekst: { display: 'flex', alignItems: 'center', gap: 4 },
  groepen: { flexDirection: 'column', flexWrap: 'nowrap', alignItems: 'stretch', gap: 5, marginTop: 2 },
  bol: { display: 'flex', width: '100%', justifyContent: 'space-between', boxSizing: 'border-box', minWidth: 0 },
  vakNaam: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 },
  // Zwevend naast het vak, zodat de kolom zelf mag scrollen
  lijst: { position: 'fixed', paddingTop: 0, paddingLeft: 6, zIndex: 60, maxHeight: 'calc(100vh - 16px)', overflowY: 'auto' },
  plus: { alignSelf: 'center', marginTop: 4 },
}
