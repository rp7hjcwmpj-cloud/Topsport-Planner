// EXPORT UIT DE OUDE WEEKPLANNING-APP
//
// 1. Open de oude weekplanning (weekplanning.html) en log in als beheerder,
//    zodat alle gegevens uit de SharePoint-lijst zijn geladen (wacht tot
//    "gesynchroniseerd").
// 2. Open de ontwikkelaarsconsole van de browser (Mac: Cmd+Option+J in Chrome,
//    Cmd+Option+C in Safari) en plak deze hele code. Druk op Enter.
// 3. Er wordt een bestand weekplanning-export.json gedownload. Dat bestand gaat
//    naar het importscript: node scripts/import-sharepoint.mjs weekplanning-export.json
//
// Het bestand bevat alle gegevens van de school (ook namen en cijfers):
// bewaar het veilig en verwijder het na de import.
(() => {
  const data = {}
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    if (!/^wp_/.test(k) || ['wp_m365cfg', 'wp_zrm_token', 'wp_curStu', 'wp_coachLastSeen'].includes(k)) continue
    data[k] = localStorage.getItem(k)
  }
  const blob = new Blob([JSON.stringify({ geexporteerd: new Date().toISOString(), data }, null, 1)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'weekplanning-export.json'
  a.click()
  console.log(`Geëxporteerd: ${Object.keys(data).length} onderdelen (${Object.keys(data).join(', ')})`)
})()
