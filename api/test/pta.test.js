// Uitlezen van PTA's (api/src/lib/pta.js)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { leesPta, leesMoment, leesDuur, vakCode, jaarKort } from '../src/lib/pta.js'

const regel = (...delen) => ({ items: delen.map(([x, s]) => ({ x, s })) })

test('moment, duur, vak en schooljaar', () => {
  assert.equal(jaarKort('Programma van toetsing en afsluiting Schooljaar 2026 - 2027'), '26-27')
  assert.deepEqual(leesMoment('per 2 26-27', '26-27'), { periode: 2, ditJaar: true })
  assert.deepEqual(leesMoment('per 1 25-26', '26-27'), { periode: 1, ditJaar: false })
  assert.deepEqual(leesMoment('25-27', '26-27'), { periode: null, ditJaar: true })
  assert.deepEqual(leesMoment('per 1,2,3 25-26', '26-27'), { periode: null, ditJaar: false })
  assert.equal(leesDuur('100 min.'), 100)
  assert.equal(leesDuur('20 uur p.p.'), null)
  assert.equal(vakCode('wiskunde A'), 'WiA')
  assert.equal(vakCode('bedrijfseconomie'), 'BEC')
  assert.equal(vakCode('economie'), 'EC')
  assert.equal(vakCode('culturele en kunstzinnige vorming'), 'CKV')
})

test('toetsen uit de opbouw van het PTA', () => {
  const pagina = [
    regel([74, 'Programma van toetsing en afsluiting Schooljaar 2026 - 2027']),
    regel([24, 'Studie:HAVO 5 SJTA'], [324, 'Vak:Nederlands']),
    regel([24, 'Domein A1: Analyseren en interpreteren']),
    regel([24, 'SE04'], [108, 'Tedtalk']),
    regel([24, 'Moment:'], [108, 'per 1 26-27'], [234, 'Weegfactor:'], [288, '20']),
    regel([288, 'Tedtalk. Geef een presentatie.']),
    regel([24, 'Tijdsduur:'], [108, '15 min'], [234, 'Leerstof:']),
    regel([24, 'Wijze van toetsing:'], [108, 'Presentatie']),
    regel([24, 'Type toets:'], [108, 'Toets']),
    regel([24, 'Herkansing:'], [108, 'Ja']),
    regel([24, 'Examenstof:'], [145, 'Eindtermen:']),
    regel([36, 'verplicht SE'], [145, 'B, D']),
    regel([24, 'þ']),
    regel([24, 'SE01'], [108, 'Schrijfvaardigheid']),
    regel([24, 'Moment:'], [108, 'per 1 25-26'], [234, 'Weegfactor:'], [288, '10']),
    regel([297, '2']),
  ]
  const r = leesPta([pagina])
  assert.equal(r.schooljaar, '26-27')
  assert.equal(r.studie, 'HAVO 5 SJTA')
  assert.equal(r.toetsen.length, 2)
  const [a, b] = r.toetsen
  assert.equal(a.vak, 'NE'); assert.equal(a.code, 'SE04'); assert.equal(a.omschrijving, 'Tedtalk')
  assert.equal(a.weging, 20); assert.equal(a.duur_minuten, 15); assert.equal(a.periode, 1); assert.equal(a.dit_jaar, true)
  assert.equal(a.wijze, 'Presentatie'); assert.equal(a.soort, 'Toets'); assert.equal(a.herkansbaar, true)
  assert.equal(a.eindtermen, 'B, D'); assert.equal(a.leerstof, 'Tedtalk. Geef een presentatie.')
  assert.equal(b.dit_jaar, false)
})
