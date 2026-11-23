// Stijl van de pagina's die uit de weekplanning-app zijn overgezet, in de
// kleuren en vormen van Plan-it (zie PlanDashboard.css).
export const P = {
  page: {
    display: 'flex', flexDirection: 'column', minHeight: '100vh', backgroundColor: '#F7F6F3', color: '#1E1F22',
    fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
  },
  inhoud: { width: '100%', maxWidth: 1100, margin: '0 auto', padding: '12px 16px 40px', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 16 },
  kopRij: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  titel: { fontSize: 24, fontWeight: 600, letterSpacing: '-0.02em', margin: 0, flex: 1, minWidth: 0 },
  sub: { fontSize: 13, color: '#77756F', margin: '2px 0 0' },
  kaart: { background: '#fff', border: '1px solid #E7E4DE', borderRadius: 18, padding: '16px 18px', boxShadow: '0 1px 2px rgba(30,31,34,.04)' },
  kaartTitel: { fontSize: 15, fontWeight: 600, margin: '0 0 10px' },
  input: {
    padding: '8px 12px', border: '1.5px solid #E7E4DE', borderRadius: 8, fontSize: 14,
    fontFamily: 'inherit', outline: 'none', background: '#fff', boxSizing: 'border-box', minWidth: 0,
  },
  knop: {
    padding: '8px 16px', border: '1.5px solid #E7E4DE', borderRadius: 999, background: '#fff',
    fontSize: 13.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', color: '#1E1F22',
  },
  knopBlauw: {
    padding: '8px 18px', border: 'none', borderRadius: 999, background: '#2D82B5', color: '#fff',
    fontSize: 13.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
  },
  klein: { fontSize: 12, color: '#A8A59F' },
  leeg: { color: '#A8A59F', fontSize: 13.5, margin: 0, padding: '12px 0' },
  chip: { fontSize: 11.5, fontWeight: 600, padding: '3px 9px', borderRadius: 999, whiteSpace: 'nowrap', background: '#F1EFEB', color: '#5B5953' },
  tabel: { width: '100%', borderCollapse: 'collapse', fontSize: 13.5 },
  th: { textAlign: 'left', fontSize: 12, fontWeight: 600, color: '#77756F', padding: '6px 8px', borderBottom: '1px solid #E7E4DE' },
  td: { padding: '8px', borderBottom: '1px solid #EFEDE9', verticalAlign: 'top' },
  fout: { color: '#C0392B', fontSize: 13, margin: 0 },
  gelukt: { color: '#065F46', fontSize: 13, margin: 0 },
}
