import { InputError } from './errors.ts';

const curated = `en-US en-GB en-CA en-AU en-NZ en-IE en-ZA en-NG en-KE en-GH en-IN en-SG en-PH en-JM en-TT en-BZ
fr-FR fr-CA fr-BE fr-CH fr-LU fr-SN fr-CI fr-CM fr-MA fr-TN fr-DZ fr-CD fr-MG fr-HT
es-ES es-MX es-AR es-CL es-CO es-PE es-EC es-BO es-PY es-UY es-VE es-CR es-PA es-GT es-HN es-SV es-NI es-DO es-PR es-CU es-US
pt-BR pt-PT pt-AO pt-MZ pt-CV de-DE de-AT de-CH de-LU it-IT it-CH nl-NL nl-BE sv-SE sv-FI da-DK nb-NO nn-NO fi-FI is-IS fo-FO
pl-PL cs-CZ sk-SK sl-SI hr-HR bs-BA sr-RS sr-Latn-RS mk-MK bg-BG ro-RO hu-HU sq-AL el-GR tr-TR az-AZ uz-UZ kk-KZ ky-KG tk-TM
ru-RU ru-KZ uk-UA be-BY lt-LT lv-LV et-EE ka-GE hy-AM he-IL ar-EG ar-SA ar-AE ar-JO ar-LB ar-IQ ar-KW ar-QA ar-MA ar-DZ ar-TN ar-LY ar-SD
fa-IR fa-AF ur-PK ur-IN ps-AF hi-IN bn-BD bn-IN pa-IN gu-IN mr-IN ne-NP si-LK ta-IN ta-LK te-IN kn-IN ml-IN or-IN as-IN
zh-CN zh-TW zh-HK zh-SG yue-HK ja-JP ko-KR th-TH vi-VN id-ID ms-MY ms-BN fil-PH km-KH lo-LA my-MM mn-MN bo-CN dz-BT
sw-KE sw-TZ am-ET ti-ET om-ET so-SO ha-NG yo-NG ig-NG zu-ZA xh-ZA af-ZA rw-RW ln-CD mg-MG
cy-GB ga-IE gd-GB eu-ES ca-ES gl-ES mt-MT lb-LU se-NO br-FR mi-NZ haw-US sm-WS to-TO
ar-EG-u-nu-arab hi-IN-u-nu-deva th-TH-u-nu-thai bn-BD-u-nu-beng fa-IR-u-nu-arabext`;

export const localeTags: readonly string[] = Intl.DateTimeFormat.supportedLocalesOf(curated.split(/\s+/));
export const numberingSystems: readonly string[] = Intl.supportedValuesOf('numberingSystem');

export function withNumbering(locale: string, input?: unknown): string {
  if (input === undefined) return locale;
  if (typeof input !== 'string' || !numberingSystems.includes(input)) {
    throw new InputError(
      'INVALID_NUMBERING_SYSTEM',
      'Use a numbering_system supported by Intl.',
      'numbering_system',
    );
  }
  return new Intl.Locale(locale, { numberingSystem: input }).toString();
}

const english = new Intl.DisplayNames('en', { type: 'language' });
function sample(tag: string, numberingSystem?: string) {
  const number = new Intl.NumberFormat(tag, { numberingSystem });
  return { numberingSystem: number.resolvedOptions().numberingSystem, sampleNumber: number.format(123456.78) };
}

export const catalog = localeTags.map(tag => {
  const { baseName } = new Intl.Locale(tag);
  return {
    tag,
    baseName,
    englishName: english.of(baseName) ?? tag,
    nativeName: new Intl.DisplayNames(tag, { type: 'language' }).of(baseName) ?? tag,
    ...sample(tag),
  };
});

// There are finitely many supported digit systems. Keep the rendered samples,
// never one formatter per user-supplied locale tag.
const samples = new Map<string, ReturnType<typeof sample>[]>();
function samplesFor(override?: string) {
  if (!override || !numberingSystems.includes(override)) return catalog;
  let values = samples.get(override);
  if (!values) {
    values = localeTags.map(tag => sample(tag, override));
    samples.set(override, values);
  }
  return values;
}

export function localeCatalog(locale: string) {
  const localized = new Intl.DisplayNames(locale, { type: 'language' });
  const numbers = samplesFor(new Intl.Locale(locale).numberingSystem);
  return {
    locale,
    locales: catalog.map(({ baseName, tag, englishName, nativeName }, index) => ({
      tag,
      englishName,
      nativeName,
      name: localized.of(baseName) ?? tag,
      numberingSystem: numbers[index].numberingSystem,
      sampleNumber: numbers[index].sampleNumber,
    })),
  };
}
