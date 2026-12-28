/**
 * Proper names that ARE core vocabulary.
 *
 * Personal names and most place names are dropped from the lexicon, but a beginner needs
 * "Japan", "Hindi", "London", "Monday" and "March" long before rank 5,000. A proper-noun entry is
 * kept when its primary English gloss is one of the names below: countries, continents and
 * regions, languages, major cities, months, weekdays and a few festivals.
 */
const COUNTRIES = `
afghanistan albania algeria andorra angola argentina armenia australia austria azerbaijan bahrain bangladesh belarus belgium belize
benin bhutan bolivia bosnia botswana brazil brunei bulgaria burundi cambodia cameroon canada chad chile china colombia comoros congo
croatia cuba cyprus czechia denmark djibouti ecuador egypt england eritrea estonia ethiopia fiji finland france gabon gambia georgia
germany ghana greece guatemala guinea guyana haiti honduras hungary iceland india indonesia iran iraq ireland israel italy jamaica
japan jordan kazakhstan kenya korea kuwait kyrgyzstan laos latvia lebanon liberia libya lithuania luxembourg macau madagascar malawi
malaysia maldives mali malta mauritania mauritius mexico moldova monaco mongolia montenegro morocco mozambique myanmar burma namibia
nepal netherlands holland nicaragua niger nigeria norway oman pakistan palestine panama paraguay peru philippines poland portugal
qatar romania russia rwanda scotland senegal serbia singapore slovakia slovenia somalia spain sudan suriname sweden switzerland syria
taiwan tajikistan tanzania thailand tibet togo tunisia turkey turkmenistan uganda ukraine britain america usa uruguay uzbekistan
vatican venezuela vietnam wales yemen zambia zimbabwe bengal punjab kashmir quebec catalonia`;

const REGIONS = `africa asia europe antarctica oceania arabia earth atlantic pacific mediterranean sahara himalayas alps andes amazon nile ganges yangtze`;

const LANGUAGES = `
arabic bengali bangla chinese mandarin cantonese english french german hindi urdu italian japanese korean portuguese russian spanish
castilian turkish persian farsi greek latin hebrew dutch swedish polish vietnamese thai indonesian malay tamil telugu marathi gujarati
punjabi sanskrit nepali swahili catalan basque galician irish ukrainian czech hungarian romanian danish norwegian finnish tagalog
hindustani putonghua`;

const CITIES = `
beijing peking shanghai guangzhou canton shenzhen chengdu chongqing tianjin wuhan xi'an nanjing hangzhou taipei tokyo seoul delhi
mumbai bombay kolkata calcutta chennai madras bangalore bengaluru hyderabad ahmedabad pune jaipur lucknow varanasi agra dhaka
chittagong karachi lahore islamabad kathmandu colombo cairo alexandria riyadh jeddah mecca medina dubai doha baghdad damascus beirut
amman jerusalem tunis algiers casablanca rabat marrakesh khartoum tripoli istanbul tehran paris marseille lyon toulouse bordeaux
brussels geneva montreal dakar abidjan kinshasa london manchester dublin edinburgh berlin munich vienna rome milan venice madrid
barcelona seville valencia lisbon porto athens moscow chicago washington miami boston toronto guadalajara monterrey havana bogotá
bogota medellín lima quito caracas santiago montevideo brasília brasilia luanda maputo sydney melbourne`;

const CALENDAR = `
monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october
november december christmas easter ramadan eid diwali holi`;

const parse = (block: string): string[] => block.split(/\s+/).filter(Boolean);

/** Names of more than one word. */
const MULTIWORD = [
  'burkina faso', 'cape verde', 'costa rica', 'czech republic', 'dominican republic', 'east timor', 'el salvador', 'equatorial guinea',
  'guinea-bissau', 'hong kong', 'ivory coast', 'new zealand', 'north korea', 'papua new guinea', 'puerto rico', 'saudi arabia',
  'sierra leone', 'south africa', 'south korea', 'sri lanka', 'united arab emirates', 'united kingdom', 'great britain',
  'united states', 'united states of america', 'soviet union', 'west bengal', 'north america', 'south america', 'latin america',
  'middle east', 'yellow river', 'standard chinese', 'modern standard arabic', 'egyptian arabic', 'new delhi', 'abu dhabi',
  'kuwait city', 'quebec city', 'new york', 'los angeles', 'san francisco', 'mexico city', 'buenos aires', 'la paz', 'san juan',
  'são paulo', 'sao paulo', 'rio de janeiro', 'new year', 'spring festival', 'durga puja',
];

export const CORE_NAMES: ReadonlySet<string> = new Set([
  ...parse(COUNTRIES), ...parse(REGIONS), ...parse(LANGUAGES), ...parse(CITIES), ...parse(CALENDAR), ...MULTIWORD,
]);

/**
 * Is this proper noun core vocabulary? `gloss` is the entry's primary English gloss
 * ("Japan", "the Hindi language", "Beijing, capital of China").
 */
export function isCoreName(gloss: string | undefined): boolean {
  if (!gloss) return false;
  for (const part of gloss.toLowerCase().split(/\s*[,;]\s*/).slice(0, 2)) {
    const name = part
      .replace(/^(?:the|a|an)\s+/, '')
      .replace(/\s+(?:language|city|province|country|republic)$/, '')
      .replace(/^(?:republic|kingdom|state|city|month|people's republic) of\s+/, '')
      .trim();
    if (CORE_NAMES.has(name)) return true;
    // "Modern Standard Hindi", "Standard Chinese"
    const words = name.split(/\s+/);
    if (words.length <= 3 && words.slice(0, -1).every((w) => w === 'modern' || w === 'standard') && CORE_NAMES.has(words[words.length - 1]!)) return true;
  }
  return false;
}
