/**
 * Vocabulary the engine understands: places, identities and fields of study.
 * To teach the extension a new term, add it here.
 */
import { escapeRegExp, normalizeText } from '../utils/helpers.js';

// ---------------------------------------------------------------- Countries

const COUNTRY_CODES = (
  'AF AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG BF BI KH CM CA CV CF ' +
  'TD CL CN CO KM CG CD CR CI HR CU CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH ' +
  'GR GD GT GN GW GY HT HN HK HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KI KP KR KW KG LA LV LB LS LR ' +
  'LY LI LT LU MG MW MY MV ML MT MH MR MU MX FM MD MC MN ME MA MZ MM NA NR NP NL NZ NI NE NG MK NO OM ' +
  'PK PW PS PA PG PY PE PH PL PT QA RO RU RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SB SO ZA SS ES ' +
  'LK SD SR SE CH SY TW TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VA VE VN YE ZM ZW'
).split(' ');

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });

/** Sorted [{ code, name }] list, used for the profile form. */
export const COUNTRIES = COUNTRY_CODES.map((code) => ({ code, name: regionNames.of(code) })).sort(
  (a, b) => a.name.localeCompare(b.name),
);

export function countryName(code) {
  if (code === 'US' || code === 'GB') return `the ${regionNames.of(code)}`;
  return code ? regionNames.of(code) : '';
}

const COUNTRY_ALIASES = {
  US: ['United States of America', 'U.S.A.', 'U.S.', 'USA', 'US'],
  GB: ['U.K.', 'UK', 'Great Britain'],
  AE: ['UAE'],
  TR: ['Turkey'],
  CZ: ['Czech Republic'],
  CI: ['Ivory Coast'],
  KR: ['South Korea'],
};

/** Adjectives that name a country, as in "Canadian citizens". */
export const DEMONYMS = {
  Canadian: 'CA', American: 'US', British: 'GB', Australian: 'AU', Indian: 'IN', Irish: 'IE',
  French: 'FR', German: 'DE', Mexican: 'MX', Nigerian: 'NG', Pakistani: 'PK', Chinese: 'CN',
  Brazilian: 'BR', Jamaican: 'JM', Kenyan: 'KE', Ghanaian: 'GH', 'South African': 'ZA',
  Singaporean: 'SG', Filipino: 'PH', 'New Zealand': 'NZ', 'U.S.': 'US', US: 'US', UK: 'GB',
};

// ------------------------------------------------------ Provinces and states

export const REGIONS = {
  CA: {
    AB: 'Alberta', BC: 'British Columbia', MB: 'Manitoba', NB: 'New Brunswick',
    NL: 'Newfoundland and Labrador', NS: 'Nova Scotia', NT: 'Northwest Territories', NU: 'Nunavut',
    ON: 'Ontario', PE: 'Prince Edward Island', QC: 'Quebec', SK: 'Saskatchewan', YT: 'Yukon',
  },
  US: {
    AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado',
    CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia',
    HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas',
    KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts',
    MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
    NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico',
    NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma',
    OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina',
    SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia',
    WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
  },
};

/** Cities with an unambiguous province or state. */
const CITIES = {
  Toronto: ['CA', 'ON'], Ottawa: ['CA', 'ON'], Mississauga: ['CA', 'ON'], Brampton: ['CA', 'ON'],
  Markham: ['CA', 'ON'], Montreal: ['CA', 'QC'], Montréal: ['CA', 'QC'], Calgary: ['CA', 'AB'],
  Edmonton: ['CA', 'AB'], Vancouver: ['CA', 'BC'], Winnipeg: ['CA', 'MB'], Halifax: ['CA', 'NS'],
  Regina: ['CA', 'SK'], Saskatoon: ['CA', 'SK'], Chicago: ['US', 'IL'], Boston: ['US', 'MA'],
  Seattle: ['US', 'WA'], 'San Francisco': ['US', 'CA'], 'Los Angeles': ['US', 'CA'],
  'New York City': ['US', 'NY'], Hamilton: ['CA', 'ON'], Kitchener: ['CA', 'ON'], Waterloo: ['CA', 'ON'],
  Scarborough: ['CA', 'ON'], Vaughan: ['CA', 'ON'], 'Richmond Hill': ['CA', 'ON'], Oshawa: ['CA', 'ON'],
  Guelph: ['CA', 'ON'], Sudbury: ['CA', 'ON'], 'Thunder Bay': ['CA', 'ON'], Burnaby: ['CA', 'BC'], Surrey: ['CA', 'BC'],
  Kelowna: ['CA', 'BC'], 'Quebec City': ['CA', 'QC'], Laval: ['CA', 'QC'], Gatineau: ['CA', 'QC'],
  Fredericton: ['CA', 'NB'], Moncton: ['CA', 'NB'], Charlottetown: ['CA', 'PE'], Whitehorse: ['CA', 'YT'],
  Yellowknife: ['CA', 'NT'], Iqaluit: ['CA', 'NU'], Houston: ['US', 'TX'], Dallas: ['US', 'TX'], Atlanta: ['US', 'GA'],
  Philadelphia: ['US', 'PA'], Detroit: ['US', 'MI'], Denver: ['US', 'CO'],
};

const PLACES = new Map();
for (const { code, name } of COUNTRIES) PLACES.set(name, { country: code });
for (const [code, names] of Object.entries(COUNTRY_ALIASES)) {
  for (const name of names) PLACES.set(name, { country: code });
}
for (const [country, regions] of Object.entries(REGIONS)) {
  for (const [region, name] of Object.entries(regions)) PLACES.set(name, { country, region, label: name });
}
PLACES.set('Québec', { country: 'CA', region: 'QC', label: 'Quebec' });
for (const [city, [country, region]] of Object.entries(CITIES)) {
  PLACES.set(city, { country, region, city, label: city });
}
// A country and a US state share this name, so it is left for the user to check.
PLACES.delete('Georgia');

const alternatives = (terms) =>
  [...terms].sort((a, b) => b.length - a.length).map(escapeRegExp).join('|');

/** Regex source for place names. Case-sensitive, so "us" is never read as the US. */
export const PLACE_SOURCE = alternatives(PLACES.keys());
export const DEMONYM_SOURCE = alternatives(Object.keys(DEMONYMS));

export function lookupPlace(name) {
  const place = PLACES.get(name);
  return place ? { ...place, label: place.label ?? countryName(place.country) } : null;
}

// --------------------------------------------------------------- Identities

/**
 * Identity terms that eligibility rules name. `includedIn` holds only
 * relationships that are true by definition (for example, Inuit are an
 * Indigenous people). Nothing else is ever derived from an answer.
 * `phrase` is how the term reads after "identify as".
 */
export const IDENTITIES = [
  { id: 'indigenous', label: 'Indigenous', pattern: 'Indigenous|Aboriginal|Native American|American Indian|Alaska Native' },
  { id: 'first_nations', label: 'First Nations', pattern: 'First Nations?', includedIn: 'indigenous' },
  { id: 'inuit', label: 'Inuit', pattern: 'Inuit|Inuk', includedIn: 'indigenous' },
  { id: 'metis', label: 'Métis', pattern: 'M[ée]tis', includedIn: 'indigenous' },
  { id: 'black', label: 'Black', pattern: 'Black|African[ -]Canadians?|African[ -]Americans?' },
  { id: 'racialized', label: 'Racialized or a visible minority', phrase: 'racialized or a visible minority', pattern: 'racialized|visible minorit(?:y|ies)|(?:people|persons?|students?) of colou?r' },
  { id: 'latino', label: 'Hispanic or Latino/a/x', pattern: 'Hispanics?|Latin[oaxe]s?|Latin[oa]\\/[aox]' },
  { id: 'south_asian', label: 'South Asian', pattern: 'South Asians?', includedIn: 'asian' },
  { id: 'asian', label: 'Asian', pattern: 'Asians?' },
  { id: 'woman', label: 'Woman', phrase: 'a woman', pattern: 'wom[ae]n|females?' },
  { id: 'man', label: 'Man', phrase: 'a man', pattern: 'm[ae]n|males?' },
  { id: 'non_binary', label: 'Non-binary', phrase: 'non-binary', pattern: 'non-?binary|gender[ -]diverse|genderqueer' },
  { id: 'transgender', label: 'Transgender', phrase: 'transgender', pattern: 'trans(?:gender)?' },
  { id: 'lgbtq', label: '2SLGBTQIA+', pattern: '(?:2S)?LGBT[QIA2S+]*|queer|two-?spirit' },
  { id: 'disability', label: 'Person with a disability', phrase: 'a person with a disability', pattern: '(?:(?:persons?|people|students?|applicants?|individuals?) )?(?:living )?with (?:a )?disabilit(?:y|ies)|disabled|(?:have|has) (?:a )?(?:documented )?disabilit(?:y|ies)' },
  { id: 'first_generation', label: 'First-generation student', phrase: 'a first-generation student', pattern: 'first[- ]generation(?: (?:college|university|post-?secondary))?' },
  { id: 'newcomer', label: 'Newcomer or recent immigrant', phrase: 'a newcomer or recent immigrant', pattern: 'newcomers?|(?:recent )?immigrants?' },
  { id: 'veteran', label: 'Veteran', phrase: 'a veteran', pattern: '(?:military )?veterans?' },
  { id: 'youth_in_care', label: 'Current or former youth in care', phrase: 'a current or former youth in care', pattern: '(?:former )?youth in care|foster (?:care|youth)' },
  { id: 'single_parent', label: 'Single parent', phrase: 'a single parent', pattern: '(?:single|sole)[- ](?:support )?parents?' },
  { id: 'muslim', label: 'Muslim', pattern: 'Muslims?' },
  { id: 'jewish', label: 'Jewish', pattern: 'Jewish' },
  { id: 'christian', label: 'Christian', pattern: 'Christians?' },
];

export const IDENTITY_BY_ID = new Map(IDENTITIES.map((item) => [item.id, item]));

/** "BIPOC" names three groups at once, any of which qualifies. */
export const BIPOC_IDS = ['black', 'indigenous', 'racialized'];

// ----------------------------------------------------------- Fields of study

/** `parent` marks a specific field that belongs to a broader one. */
export const FIELDS = [
  { id: 'computer_science', label: 'computer science', pattern: 'computer sciences?|computing science|comp\\.? ?sci|computing', parent: 'stem' },
  { id: 'software_engineering', label: 'software engineering', pattern: 'software engineering', parent: 'engineering' },
  { id: 'computer_engineering', label: 'computer engineering', pattern: 'computer engineering', parent: 'engineering' },
  { id: 'electrical_engineering', label: 'electrical engineering', pattern: 'electrical(?: and computer)? engineering', parent: 'engineering' },
  { id: 'mechanical_engineering', label: 'mechanical engineering', pattern: 'mechanical engineering', parent: 'engineering' },
  { id: 'civil_engineering', label: 'civil engineering', pattern: 'civil engineering', parent: 'engineering' },
  { id: 'chemical_engineering', label: 'chemical engineering', pattern: 'chemical engineering', parent: 'engineering' },
  { id: 'aerospace_engineering', label: 'aerospace engineering', pattern: '(?:aerospace|aeronautical) engineering', parent: 'engineering' },
  { id: 'biomedical_engineering', label: 'biomedical engineering', pattern: 'biomedical engineering', parent: 'engineering' },
  { id: 'industrial_engineering', label: 'industrial engineering', pattern: 'industrial engineering', parent: 'engineering' },
  { id: 'mechatronics', label: 'mechatronics', pattern: 'mechatronics(?: engineering)?|robotics', parent: 'engineering' },
  { id: 'engineering', label: 'engineering', pattern: 'engineering', parent: 'stem' },
  { id: 'data_science', label: 'data science', pattern: 'data (?:science|analytics)', parent: 'stem' },
  { id: 'information_technology', label: 'information technology', pattern: 'information (?:technology|systems)', parent: 'stem' },
  { id: 'artificial_intelligence', label: 'artificial intelligence', pattern: 'artificial intelligence|machine learning', parent: 'computer_science' },
  { id: 'cybersecurity', label: 'cybersecurity', pattern: 'cyber ?security', parent: 'stem' },
  { id: 'mathematics', label: 'mathematics', pattern: 'math(?:ematics|s)?', parent: 'stem' },
  { id: 'statistics', label: 'statistics', pattern: 'statistics', parent: 'stem' },
  { id: 'physics', label: 'physics', pattern: 'physics', parent: 'science' },
  { id: 'chemistry', label: 'chemistry', pattern: 'chemistry', parent: 'science' },
  { id: 'biochemistry', label: 'biochemistry', pattern: 'biochemistry', parent: 'science' },
  { id: 'neuroscience', label: 'neuroscience', pattern: 'neuroscience', parent: 'science' },
  { id: 'geology', label: 'geology', pattern: 'geology|earth sciences?', parent: 'science' },
  { id: 'agriculture', label: 'agriculture', pattern: 'agricultur(?:e|al sciences?)' },
  { id: 'biology', label: 'biology', pattern: 'biology|life sciences', parent: 'science' },
  { id: 'environmental_science', label: 'environmental science', pattern: 'environmental (?:science|studies)', parent: 'science' },
  { id: 'accounting', label: 'accounting', pattern: 'accounting', parent: 'business' },
  { id: 'finance', label: 'finance', pattern: 'finance', parent: 'business' },
  { id: 'marketing', label: 'marketing', pattern: 'marketing', parent: 'business' },
  { id: 'business', label: 'business', pattern: 'business(?: administration)?|commerce', common: true },
  { id: 'economics', label: 'economics', pattern: 'economics' },
  { id: 'nursing', label: 'nursing', pattern: 'nursing', parent: 'health' },
  { id: 'medicine', label: 'medicine', pattern: 'medicine', parent: 'health', common: true },
  { id: 'public_health', label: 'public health', pattern: 'public health', parent: 'health' },
  { id: 'pharmacy', label: 'pharmacy', pattern: 'pharmacy|pharmacology', parent: 'health' },
  { id: 'dentistry', label: 'dentistry', pattern: 'dentistry', parent: 'health' },
  { id: 'kinesiology', label: 'kinesiology', pattern: 'kinesiology', parent: 'health' },
  { id: 'health', label: 'health sciences', pattern: 'health (?:sciences?|studies|care)' },
  { id: 'psychology', label: 'psychology', pattern: 'psychology' },
  { id: 'sociology', label: 'sociology', pattern: 'sociology' },
  { id: 'political_science', label: 'political science', pattern: 'political science|politics' },
  { id: 'anthropology', label: 'anthropology', pattern: 'anthropology' },
  { id: 'criminology', label: 'criminology', pattern: 'criminology|criminal justice' },
  { id: 'geography', label: 'geography', pattern: 'geography' },
  { id: 'linguistics', label: 'linguistics', pattern: 'linguistics' },
  { id: 'urban_planning', label: 'urban planning', pattern: 'urban planning' },
  { id: 'human_resources', label: 'human resources', pattern: 'human resources', parent: 'business' },
  { id: 'film', label: 'film', pattern: 'film(?: studies| production)?', common: true },
  { id: 'social_work', label: 'social work', pattern: 'social work' },
  { id: 'journalism', label: 'journalism', pattern: 'journalism' },
  { id: 'communications', label: 'communications', pattern: 'communications', common: true },
  { id: 'english', label: 'English', pattern: 'English literature' },
  { id: 'history', label: 'history', pattern: 'history', common: true },
  { id: 'philosophy', label: 'philosophy', pattern: 'philosophy' },
  { id: 'education', label: 'education', pattern: 'education', common: true },
  { id: 'law', label: 'law', pattern: 'law', common: true },
  { id: 'design', label: 'design', pattern: '(?:graphic |industrial )?design', common: true },
  { id: 'fine_arts', label: 'fine arts', pattern: 'fine arts|visual arts' },
  { id: 'music', label: 'music', pattern: 'music', common: true },
  { id: 'architecture', label: 'architecture', pattern: 'architecture', common: true },
  { id: 'science', label: 'science', pattern: 'sciences?', parent: 'stem', common: true },
  { id: 'stem', label: 'STEM', pattern: 'STEM' },
];

export const FIELD_BY_ID = new Map(FIELDS.map((item) => [item.id, item]));

/** Field patterns, most specific first, so "software engineering" wins over "engineering". */
export const FIELD_SOURCE = FIELDS.map((item) => `(?<${item.id}>${item.pattern})`).join('|');

/** Reads the known fields out of free text such as "Computer Science and Business". */
export function fieldsInText(text) {
  const found = [];
  const regex = new RegExp(`\\b(?:${FIELD_SOURCE})\\b`, 'gi');
  for (const match of normalizeText(text).matchAll(regex)) {
    found.push(Object.keys(match.groups).find((id) => match.groups[id] != null));
  }
  return found;
}

/** True when `id` is `ancestor` or belongs to it, as physics belongs to science and STEM. */
export function fieldIsWithin(id, ancestor) {
  for (let current = id; current; current = FIELD_BY_ID.get(current)?.parent) {
    if (current === ancestor) return true;
  }
  return false;
}

// -------------------------------------------------------------- Industries

/** Kinds of business. Read only next to words such as "sector" or "companies". */
export const INDUSTRIES = [
  { id: 'technology', label: 'Technology', pattern: 'technology|tech|software|digital|information technology|ICT' },
  { id: 'agriculture', label: 'Agriculture and food production', pattern: 'agricultur(?:e|al)|agri-?food|farm(?:s|ing)?' },
  { id: 'manufacturing', label: 'Manufacturing', pattern: 'manufactur(?:ing|ers?)' },
  { id: 'retail', label: 'Retail', pattern: 'retail(?:ers?)?' },
  { id: 'hospitality', label: 'Restaurants and hospitality', pattern: 'hospitality|restaurants?|food services?' },
  { id: 'tourism', label: 'Tourism', pattern: 'tourism' },
  { id: 'health', label: 'Health and life sciences', pattern: 'health ?care|health|life sciences?|biotech(?:nology)?|medical' },
  { id: 'education', label: 'Education and training', pattern: 'education' },
  { id: 'arts', label: 'Arts, culture and media', pattern: 'creative|cultural|arts(?: and culture)?|film|music|media' },
  { id: 'clean_technology', label: 'Clean technology and energy', pattern: 'clean ?-?tech(?:nology)?|clean energy|renewable energy|energy' },
  { id: 'construction', label: 'Construction and trades', pattern: 'construction' },
  { id: 'finance', label: 'Finance and insurance', pattern: 'financial services|fin-?tech|insurance|finance' },
  { id: 'transportation', label: 'Transportation and logistics', pattern: 'transportation|logistics|trucking' },
  { id: 'professional_services', label: 'Professional services', pattern: 'professional services|consulting' },
  { id: 'natural_resources', label: 'Mining, forestry and fishing', pattern: 'mining|forestry|fisher(?:y|ies)|natural resources' },
];

export const INDUSTRY_BY_ID = new Map(INDUSTRIES.map((item) => [item.id, item]));
/** Narrow industries come first, so "clean technology" is never read as "technology". */
const NARROW_FIRST = ['clean_technology', 'health', 'finance'];
export const INDUSTRY_SOURCE = [...INDUSTRIES]
  .sort((a, b) => NARROW_FIRST.includes(b.id) - NARROW_FIRST.includes(a.id))
  .map((item) => `(?<${item.id}>${item.pattern})`).join('|');

// --------------------------------------------------------------- Languages

export const LANGUAGES = [
  'Arabic', 'ASL', 'Bengali', 'Cantonese', 'Cree', 'Dutch', 'English', 'Farsi', 'French', 'German', 'Greek', 'Gujarati',
  'Hebrew', 'Hindi', 'Inuktitut', 'Italian', 'Japanese', 'Korean', 'Mandarin', 'Ojibwe', 'Pashto', 'Polish', 'Portuguese',
  'Punjabi', 'Russian', 'Somali', 'Spanish', 'Swahili', 'Tagalog', 'Tamil', 'Turkish', 'Ukrainian', 'Urdu', 'Vietnamese',
];

// ---------------------------------------------------------- Age of majority

const MAJORITY_AT_19 = { CA: ['BC', 'NB', 'NL', 'NS', 'NT', 'NU', 'YT'], US: ['AL', 'NE'] };

/** Age of majority in Canada and the US. Null anywhere else, where it isn't known here. */
export function ageOfMajority(country, region) {
  if (!MAJORITY_AT_19[country] || !REGIONS[country][region]) return null;
  if (country === 'US' && region === 'MS') return 21;
  return MAJORITY_AT_19[country].includes(region) ? 19 : 18;
}
