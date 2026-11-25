import {
  ClipboardList, Pencil, User, Users, UsersRound, Printer, Clock, BookOpen, Hand, Sunrise, Moon, TreePalm,
  NotebookPen, Search, CalendarDays, Trash2, X, KeyRound, Mail, School, Check, Settings, MessageCircle, Presentation, UserX, DoorOpen, FileDown, House,
} from 'lucide-react'

// Lijniconen in één stijl (dunne lijn, afgeronde hoeken), in plaats van emoji.
// De grootte volgt de tekstgrootte van de knop of titel waar het icoon in staat.
const ICONEN = {
  rooster: ClipboardList, potlood: Pencil, leerling: User, leerlingen: Users, ouders: UsersRound,
  print: Printer, klok: Clock, boeken: BookOpen, hand: Hand, ochtend: Sunrise, avond: Moon,
  weekend: TreePalm, toets: NotebookPen, zoek: Search, kalender: CalendarDays, prullenbak: Trash2,
  sluit: X, sleutel: KeyRound, mail: Mail, school: School, vink: Check, instellingen: Settings,
  gesprek: MessageCircle, vergadering: Presentation, afmelding: UserX, lokaal: DoorOpen, exporteren: FileDown, huis: House,
}
const ACCENT = '#2D82B5'
// Sluiten, vinkje en zoeken nemen de tekstkleur van hun knop over; verwijderen is rood
const KLEUR = { sluit: 'currentColor', vink: 'currentColor', zoek: 'currentColor', prullenbak: '#D92D20' }

export default function Icoon({ naam, size = '1.15em', kleur, style, ...rest }) {
  const Svg = ICONEN[naam]
  if (!Svg) return null
  return (
    <Svg size={size} strokeWidth={1.75} color={kleur ?? KLEUR[naam] ?? ACCENT} aria-hidden="true"
      style={{ verticalAlign: '-0.2em', flexShrink: 0, ...style }} {...rest} />
  )
}
