// Tests van de API tegen een SQLite-database in het geheugen.
// Draaien: cd api && npm test
import { test, before } from 'node:test'
import assert from 'node:assert/strict'

process.env.SQLITE_PATH = ':memory:'
process.env.CODE_TOKEN_SECRET = 'test-geheim-0123456789abcdef'
process.env.BOOTSTRAP_ADMIN_EMAILS = 'admin@school.nl'
process.env.SCHOOL_NAAM = 'Testschool'

const { getDb } = await import('../src/lib/db.js')
const { ddl } = await import('../src/lib/ddl.js')
const { handle } = await import('../src/app.js')

const principal = (email, naam = email.split('@')[0]) =>
  Buffer.from(JSON.stringify({ identityProvider: 'aad', userDetails: email, claims: [{ typ: 'name', val: naam }] })).toString('base64')

async function call(email, path, body, extraHeaders = {}) {
  const headers = { ...extraHeaders }
  if (email) headers['x-ms-client-principal'] = principal(email)
  const r = await handle({ method: body === undefined ? 'GET' : 'POST', path: `/api/${path}`, headers, body })
  const parsed = typeof r.body === 'string' ? JSON.parse(r.body) : r.body
  return { status: r.status, ...parsed }
}
const db = (email, req) => call(email, 'db', req)
const rpc = (email, naam, args) => call(email, `rpc/${naam}`, args)

let schoolId, stuA, stuB

before(async () => {
  const d = await getDb()
  for (const s of ddl("sqlite")) d.exec(s)
})

test('eerste beheerder en school worden aangemaakt', async () => {
  const me = await call('admin@school.nl', 'me')
  assert.equal(me.role, 'admin')
  assert.ok(me.school_id)
  schoolId = me.school_id
  assert.ok(me.rechten.includes('instellingen'))
  const anon = await call(null, 'me')
  assert.equal(anon.user, null)
  const geen = await db(null, { table: 'students', op: 'select' })
  assert.equal(geen.status, 401)
})

test('leerlingen toevoegen en lezen', async () => {
  const r = await db('admin@school.nl', {
    table: 'students', op: 'insert', returning: true, select: 'id, name, klass, school_id, vakken',
    values: [{ name: 'Anna', klass: 'H4', vakken: ['NE', 'WiA'], email: 'anna@school.nl' }, { name: 'Bram', klass: 'V5', school_id: '00000000-0000-0000-0000-000000000000' }],
  })
  assert.equal(r.status, 200, JSON.stringify(r))
  assert.equal(r.data.length, 2)
  assert.deepEqual(r.data[0].vakken, ['NE', 'WiA'])
  assert.equal(r.data[1].school_id, schoolId, 'school_id wordt altijd de eigen school')
  ;[stuA, stuB] = r.data.map(x => x.id)
  const l = await db('admin@school.nl', { table: 'students', op: 'select', select: 'id, name', order: [['name', true]] })
  assert.deepEqual(l.data.map(x => x.name), ['Anna', 'Bram'])
  const one = await db('admin@school.nl', { table: 'students', op: 'select', filters: [['id', 'eq', stuA]], single: 'one' })
  assert.equal(one.data.name, 'Anna')
})

test('rollen uitnodigen: coach met toegang tot één klas, leerling koppelt bij inloggen', async () => {
  const inv = await call('admin@school.nl', 'beheer', { action: 'invite', role: 'coach', email: 'coach@school.nl', naam: 'Carla Coach' })
  assert.equal(inv.success, true, JSON.stringify(inv))
  // Coach ziet zonder koppeling geen leerlingen
  let l = await db('coach@school.nl', { table: 'students', op: 'select' })
  assert.equal(l.data.length, 0)
  const me = await call('coach@school.nl', 'me')
  assert.equal(me.role, 'coach')
  await db('admin@school.nl', { table: 'begeleider_toegang', op: 'insert', values: { user_id: me.user.id, klass: 'H4' } })
  l = await db('coach@school.nl', { table: 'students', op: 'select' })
  assert.deepEqual(l.data.map(x => x.name), ['Anna'])
  // Leerling: koppelt automatisch op het e-mailadres van de leerling
  const anna = await call('anna@school.nl', 'me')
  assert.equal(anna.role, 'leerling')
  assert.equal(anna.student_id, stuA)
})

test('planning: coach schrijft, leerling niet, buiten toegang niet', async () => {
  const ok = await db('coach@school.nl', {
    table: 'schedule_entries', op: 'upsert', onConflict: 'student_id,date,slot_id',
    values: [{ student_id: stuA, date: '2026-11-16', slot_id: 'u1', color: 'red', note: 'Training' }],
  })
  assert.equal(ok.status, 200, JSON.stringify(ok))
  // Upsert op dezelfde sleutel werkt bij
  await db('coach@school.nl', { table: 'schedule_entries', op: 'upsert', onConflict: 'student_id,date,slot_id', values: [{ student_id: stuA, date: '2026-11-16', slot_id: 'u1', color: 'blue' }] })
  const lees = await db('anna@school.nl', { table: 'schedule_entries', op: 'select', filters: [['student_id', 'eq', stuA]] })
  assert.equal(lees.data.length, 1)
  assert.equal(lees.data[0].color, 'blue')
  const leerling = await db('anna@school.nl', { table: 'schedule_entries', op: 'insert', values: { student_id: stuA, date: '2026-11-17', slot_id: 'u1', color: 'green' } })
  assert.equal(leerling.status, 403)
  const buiten = await db('coach@school.nl', { table: 'schedule_entries', op: 'insert', values: { student_id: stuB, date: '2026-11-17', slot_id: 'u1', color: 'green' } })
  assert.equal(buiten.status, 403)
  // Wijzigingslog
  const log = await db('admin@school.nl', { table: 'wijzigingen', op: 'select', order: [['created_at', true]] })
  assert.deepEqual(log.data.map(x => [x.van_kleur, x.naar_kleur]), [[null, 'red'], ['red', 'blue']])
  assert.equal(log.data[0].door_naam, 'coach')
})

test('filters: in, gte/lte, like, is, not', async () => {
  const a = 'admin@school.nl'
  const ins = await db(a, { table: 'schedule_entries', op: 'insert', values: [
    { student_id: stuA, date: '2026-11-17', slot_id: 'u2', color: 'green' },
    { student_id: stuB, date: '2026-11-18', slot_id: 'ev1', color: 'purple', note: 'Wedstrijd' },
  ] })
  assert.equal(ins.status, 200, JSON.stringify(ins))
  let r = await db(a, { table: 'schedule_entries', op: 'select', filters: [['date', 'gte', '2026-11-17'], ['date', 'lte', '2026-11-18']] })
  assert.equal(r.data.length, 2)
  r = await db(a, { table: 'schedule_entries', op: 'select', filters: [['slot_id', 'like', 'u%']] })
  assert.equal(r.data.length, 2)
  r = await db(a, { table: 'schedule_entries', op: 'select', filters: [['note', 'is', null]] })
  assert.equal(r.data.length, 1, 'een upsert zonder note laat de bestaande notitie staan')
  r = await db(a, { table: 'schedule_entries', op: 'select', filters: [['color', 'not', { op: 'in', value: ['green', 'blue'] }]] })
  assert.deepEqual(r.data.map(x => x.color), ['purple'])
  r = await db(a, { table: 'schedule_entries', op: 'select', filters: [['student_id', 'in', [stuA, stuB]]], count: 'exact', head: true })
  assert.equal(r.count, 3)
})

test('toetslokaal: vol is vol', async () => {
  const a = 'admin@school.nl'
  await db(a, { table: 'toetslokaal', op: 'upsert', onConflict: 'school_id', values: { school_id: schoolId, plekken: 1 } })
  const een = await db(a, { table: 'schedule_entries', op: 'upsert', onConflict: 'student_id,date,slot_id', values: { student_id: stuA, date: '2026-11-19', slot_id: 'u3', color: 'yellow', note: 'Toets NE (50 min)' } })
  assert.equal(een.status, 200)
  const twee = await db(a, { table: 'schedule_entries', op: 'upsert', onConflict: 'student_id,date,slot_id', values: { student_id: stuB, date: '2026-11-19', slot_id: 'u3', color: 'yellow' } })
  assert.equal(twee.status, 409)
  assert.match(twee.error.message, /vol/)
  const dag = await rpc(a, 'toetslokaal_dag', { p_school: schoolId, p_datum: '2026-11-19' })
  assert.equal(dag.data.length, 1)
  assert.equal(dag.data[0].naam, 'Anna')
  await db(a, { table: 'toetslokaal', op: 'update', values: { plekken: 10 }, filters: [['school_id', 'eq', schoolId]] })
})

test('verlof: aanvragen, goedkeuren met toets, toets verplaatsen', async () => {
  // Een leerling kan zijn aanvraag niet zelf goedkeuren: de server zet de status altijd op 'aangevraagd'
  const a2 = await db('anna@school.nl', {
    table: 'verlof_aanvragen', op: 'insert', returning: true, single: 'one',
    values: { student_id: stuA, datum_van: '2026-11-19', datum_tot: '2026-11-19', reden: 'wedstrijd', toelichting: 'NK', status: 'goedgekeurd' },
  })
  assert.equal(a2.status, 200, JSON.stringify(a2))
  assert.equal(a2.data.status, 'aangevraagd')
  const id = a2.data.id
  const lijst = await db('coach@school.nl', { table: 'verlof_aanvragen', op: 'select', select: '*, students(name, klass)' })
  assert.equal(lijst.data[0].students.name, 'Anna')
  const b = await rpc('coach@school.nl', 'verlof_beoordelen', { p_id: id, p_akkoord: true })
  assert.equal(b.data.status, 'goedgekeurd', JSON.stringify(b))
  assert.equal(b.data.toets_herplannen, true)
  const dag = await db('admin@school.nl', { table: 'schedule_entries', op: 'select', filters: [['student_id', 'eq', stuA], ['date', 'eq', '2026-11-19']], order: [['slot_id', true]] })
  const perUur = Object.fromEntries(dag.data.map(e => [e.slot_id, e.color]))
  assert.equal(perUur.u3, 'yellow', 'de toets blijft staan')
  assert.equal(perUur.u1, 'purple')
  const v = await rpc('coach@school.nl', 'verlof_toets_verplaatsen', { p_id: id, p_van_datum: '2026-11-19', p_van_slots: ['u3'], p_naar_datum: '2030-01-07', p_naar_slots: ['u4'] })
  assert.equal(v.data.toets_herplannen, false, JSON.stringify(v))
  const naar = await db('admin@school.nl', { table: 'schedule_entries', op: 'select', filters: [['student_id', 'eq', stuA], ['date', 'eq', '2030-01-07']], single: 'one' })
  assert.equal(naar.data.color, 'yellow')
  assert.equal(naar.data.note, 'Toets NE (50 min)')
})

test('groepswijziging slaat toetsen over', async () => {
  const r = await rpc('admin@school.nl', 'planning_groepswijziging', {
    p_students: [stuA, stuB], p_van: '2030-01-07', p_tot: '2030-01-07', p_vanaf_uur: 3, p_tot_uur: 5, p_kleur: 'red', p_opmerking: 'Toernooi',
  })
  assert.equal(r.data[0].ingevuld, 5, JSON.stringify(r))
  assert.deepEqual(r.data[0].leerlingen_met_toets, [stuA])
})

test('ziekmelding en cijfers', async () => {
  const z = await db('coach@school.nl', { table: 'ziekmeldingen', op: 'insert', returning: true, single: 'one', values: { student_id: stuA, van: '2026-11-20', tot: '2026-11-21', toelichting: 'Griep' } })
  assert.equal(z.status, 200, JSON.stringify(z))
  assert.equal(z.data.gemeld_door_naam, 'coach')
  const zl = await db('anna@school.nl', { table: 'ziekmeldingen', op: 'select' })
  assert.equal(zl.data.length, 1)
  const leerlingMeldt = await db('anna@school.nl', { table: 'ziekmeldingen', op: 'insert', values: { student_id: stuA, van: '2026-11-22' } })
  assert.equal(leerlingMeldt.status, 403)
  const c = await db('coach@school.nl', { table: 'cijfers', op: 'insert', returning: true, values: { student_id: stuA, vak: 'WiA', cijfer: '7,5', pta: true, weging: 2 } })
  assert.equal(c.status, 200, JSON.stringify(c))
  assert.equal(c.data[0].weging, 2)
  assert.equal(c.data[0].pta, true)
  const leerlingCijfers = await db('anna@school.nl', { table: 'cijfers', op: 'select' })
  assert.equal(leerlingCijfers.data.length, 0)
})

test('ouder- en klasschermcode', async () => {
  const oc = await call('admin@school.nl', 'beheer', { action: 'ouder_code', studentId: stuB })
  assert.match(oc.code, /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/)
  const fout = await call(null, 'code-login', { soort: 'ouder', code: 'AAAA-BBBB-CCCC' })
  assert.equal(fout.status, 401)
  const t = await call(null, 'code-login', { soort: 'ouder', code: oc.code.toLowerCase() })
  assert.ok(t.token)
  const ouder = await call(null, 'db', { table: 'students', op: 'select', select: 'id, name' }, { 'x-wp-token': t.token })
  assert.deepEqual(ouder.data.map(x => x.name), ['Bram'])
  const schrijf = await call(null, 'db', { table: 'schedule_entries', op: 'insert', values: { student_id: stuB, date: '2026-12-01', slot_id: 'u1', color: 'green' } }, { 'x-wp-token': t.token })
  assert.equal(schrijf.status, 403)
  const vals = await call(null, 'db', { table: 'students', op: 'select' }, { 'x-wp-token': t.token + 'x' })
  assert.equal(vals.status, 401)

  await call('admin@school.nl', 'beheer', { action: 'display_code', code: 'klas2026' })
  const d = await call(null, 'code-login', { soort: 'display', code: 'klas2026' })
  const scherm = await call(null, 'db', { table: 'students', op: 'select', select: 'name' }, { 'x-wp-token': d.token })
  assert.equal(scherm.data.length, 2)
})

test('verborgen kolommen en onbekende tabellen', async () => {
  const r = await db('admin@school.nl', { table: 'students', op: 'select', select: 'ouder_code_hash' })
  assert.equal(r.status, 400)
  const s = await db('admin@school.nl', { table: 'students', op: 'select' })
  assert.ok(!('ouder_code_hash' in s.data[0]))
  const t = await db('admin@school.nl', { table: 'sqlite_master', op: 'select' })
  assert.equal(t.status, 400)
  const inj = await db('admin@school.nl', { table: 'students', op: 'select', order: [['name; DROP TABLE students', true]] })
  assert.equal(inj.status, 400)
})

test('leerling verwijderen ruimt alles op', async () => {
  const d = await db('admin@school.nl', { table: 'students', op: 'delete', filters: [['id', 'eq', stuB]] })
  assert.equal(d.status, 200, JSON.stringify(d))
  const rest = await db('admin@school.nl', { table: 'schedule_entries', op: 'select', filters: [['student_id', 'eq', stuB]] })
  assert.equal(rest.data.length, 0)
  const coachMagNiet = await db('coach@school.nl', { table: 'students', op: 'delete', filters: [['id', 'eq', stuA]] })
  assert.equal(coachMagNiet.status, 403)
})

test('aanwezigheid: status en export', async () => {
  const a = 'admin@school.nl'
  const r = await db(a, { table: 'aanwezigheid', op: 'upsert', onConflict: 'student_id,datum', values: { student_id: stuA, datum: '2030-01-08', aanwezig: true, status: 'mod', notitie: 'te laat' } })
  assert.equal(r.status, 200, JSON.stringify(r))
  const e = await rpc(a, 'aanwezigheid_export', { p_van: '2030-01-07', p_tot: '2030-01-08' })
  assert.equal(e.data?.weken?.[0], '2030-W02', JSON.stringify(e))
  const anna = e.data.leerlingen.find(x => x.naam === 'Anna')
  // 7 jan: u3 en u5 rood (groepswijziging), u4 toets → 8 uur op school; 8 jan: 10
  assert.equal(anna.verwacht['2030-W02'], 18)
  assert.equal(anna.wijziging['2030-W02'], 10)
})

test('alleen de eigen tenant als AZURE_TENANT_ID is ingesteld', async () => {
  process.env.AZURE_TENANT_ID = '925a59f1-0000-0000-0000-000000000000'
  try {
    const p = (tid) => Buffer.from(JSON.stringify({ userDetails: 'admin@school.nl', claims: tid ? [{ typ: 'http://schemas.microsoft.com/identity/claims/tenantid', val: tid }] : [] })).toString('base64')
    const zonder = await handle({ method: 'GET', path: '/api/me', headers: { 'x-ms-client-principal': p(null) } })
    assert.equal(JSON.parse(zonder.body).user, null)
    const ander = await handle({ method: 'GET', path: '/api/me', headers: { 'x-ms-client-principal': p('11111111-0000-0000-0000-000000000000') } })
    assert.equal(JSON.parse(ander.body).user, null)
    const eigen = await handle({ method: 'GET', path: '/api/me', headers: { 'x-ms-client-principal': p('925A59F1-0000-0000-0000-000000000000') } })
    assert.equal(JSON.parse(eigen.body).role, 'admin')
  } finally { delete process.env.AZURE_TENANT_ID }
})
