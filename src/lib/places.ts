/**
 * Dependent places below country level. Only Bangladesh has a list (ISO 3166-2:BD divisions and districts). Other
 * countries use free text, so no place is invented and no coverage is claimed. City or area is always free text.
 */
export type Place = { code: string; name: string }

const DIVISIONS: [string, string, string][] = [
  ['BD-A', 'Barishal', '02 Barguna|06 Barishal|07 Bhola|25 Jhalokathi|51 Patuakhali|50 Pirojpur'],
  ['BD-B', 'Chattogram', "01 Bandarban|04 Brahmanbaria|09 Chandpur|10 Chattogram|08 Cumilla|11 Cox's Bazar|16 Feni|29 Khagrachhari|31 Lakshmipur|47 Noakhali|56 Rangamati"],
  ['BD-C', 'Dhaka', '13 Dhaka|15 Faridpur|18 Gazipur|17 Gopalganj|26 Kishoreganj|36 Madaripur|33 Manikganj|35 Munshiganj|40 Narayanganj|42 Narsingdi|53 Rajbari|62 Shariatpur|63 Tangail'],
  ['BD-D', 'Khulna', '05 Bagerhat|12 Chuadanga|22 Jashore|23 Jhenaidah|27 Khulna|30 Kushtia|37 Magura|39 Meherpur|43 Narail|58 Satkhira'],
  ['BD-H', 'Mymensingh', '21 Jamalpur|34 Mymensingh|41 Netrakona|57 Sherpur'],
  ['BD-E', 'Rajshahi', '03 Bogura|45 Chapai Nawabganj|24 Joypurhat|48 Naogaon|44 Natore|49 Pabna|54 Rajshahi|59 Sirajganj'],
  ['BD-F', 'Rangpur', '14 Dinajpur|19 Gaibandha|28 Kurigram|32 Lalmonirhat|46 Nilphamari|52 Panchagarh|55 Rangpur|64 Thakurgaon'],
  ['BD-G', 'Sylhet', '20 Habiganj|38 Moulvibazar|61 Sunamganj|60 Sylhet'],
]

/** Null: this country has no list, so use free text. */
export function regionsOf(country: string | null | undefined): Place[] | null {
  return country === 'BD' ? DIVISIONS.map(([code, name]) => ({ code, name })) : null
}
export function districtsOf(country: string | null | undefined, region: string | null | undefined): Place[] | null {
  if (country !== 'BD') return null
  const d = DIVISIONS.find(([code]) => code === region)
  return d ? d[2].split('|').map((x) => ({ code: `BD-${x.slice(0, 2)}`, name: x.slice(3) })).sort((a, b) => a.name.localeCompare(b.name)) : []
}
