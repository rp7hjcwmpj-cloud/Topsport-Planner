// Stijl van de vensters (overgenomen van GroepsWijziging), voor de onderdelen
// die uit de weekplanning-app zijn overgezet.
export const V = {
  overlay: {
    position: 'fixed', inset: 0, zIndex: 200, backgroundColor: 'rgba(0,0,0,0.35)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
  },
  modal: {
    border: '1px solid #F3D2A6',
    backgroundColor: '#fff', borderRadius: 14, width: '100%', maxWidth: 560,
    maxHeight: 'calc(100vh - 32px)', display: 'flex', flexDirection: 'column',
    boxShadow: '0 12px 40px rgba(0,0,0,0.18)', fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
  },
  kop: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, padding: '18px 22px 12px', borderBottom: '1px solid #EDEBE7' },
  titel: { fontSize: 17, fontWeight: 800, color: '#1E1F22' },
  sub: { fontSize: 13, color: '#77756F', marginTop: 4 },
  sluit: { border: 'none', background: 'none', fontSize: 18, color: '#A8A59F', cursor: 'pointer' },
  body: { padding: '14px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 },
  label: { fontSize: 12, fontWeight: 700, color: '#666', marginTop: 4 },
  rij: { display: 'flex', gap: 10 },
  veld: { display: 'flex', flexDirection: 'column', gap: 4 },
  input: {
    padding: '8px 12px', border: '1.5px solid #E7E4DE', borderRadius: 8, fontSize: 14,
    fontFamily: 'inherit', outline: 'none', background: '#fff', width: '100%', boxSizing: 'border-box', minWidth: 0,
  },
  lijstKop: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  link: { border: 'none', background: 'none', padding: 0, color: '#2D82B5', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' },
  teller: { fontSize: 12, fontWeight: 800, color: '#2D82B5', background: '#E5EFF6', border: '1px solid #D6E6F1', borderRadius: 100, padding: '2px 10px' },
  lijst: { border: '1.5px solid #E7E4DE', borderRadius: 10, maxHeight: 190, minHeight: 80, overflowY: 'auto', flexShrink: 0 },
  regel: { display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', borderBottom: '1px solid #EDEBE7', cursor: 'pointer', fontSize: 14 },
  naam: { fontWeight: 700, color: '#1E1F22', whiteSpace: 'nowrap' },
  meta: { fontSize: 12, color: '#A8A59F', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  leeg: { color: '#A8A59F', fontSize: 13, margin: 0, padding: '10px' },
  vink: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#444', cursor: 'pointer' },
  statussen: { display: 'flex', flexWrap: 'wrap', gap: 8 },
  status: {
    display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 100,
    border: '1.5px solid', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  },
  bol: { width: 9, height: 9, borderRadius: '50%', display: 'inline-block' },
  fout: { color: '#C0392B', fontSize: 13, margin: 0 },
  gelukt: { color: '#065F46', background: '#D1FAE5', borderRadius: 8, padding: '10px 12px', fontSize: 14, fontWeight: 700, margin: 0 },
  waarschuwing: {
    background: '#FFF7E0', border: '1.5px solid #FFC107', borderRadius: 10, padding: '10px 12px',
    fontSize: 13, color: '#6B4E00', display: 'flex', flexDirection: 'column', gap: 3,
  },
  voet: { display: 'flex', justifyContent: 'flex-end', marginTop: 6 },
  voetBalk: { display: 'flex', alignItems: 'center', gap: 8, padding: '12px 22px 16px', borderTop: '1px solid #EDEBE7' },
  samenvatting: { flex: 1, minWidth: 0, fontSize: 12.5, color: '#666' },
  annuleer: {
    padding: '8px 16px', border: '1.5px solid #E7E4DE', borderRadius: 8, background: '#fff',
    fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
  },
  toepassen: {
    padding: '8px 20px', border: 'none', borderRadius: 8, background: '#2D82B5', color: '#fff',
    fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  },
}
