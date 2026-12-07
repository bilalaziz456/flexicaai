/**
 * The FIXED specialty list the patient app searches (PA-CL-5, decided 2026-12-06):
 * each specialty with a plain-language name, synonyms (English, Roman Urdu, Urdu —
 * "heart", "dil", "دل") and the problems patients describe instead ("chest pain").
 *
 * Doctors keep their specialties as the clinic typed them (`users.specialties`,
 * free-text labels). A label is SEARCHABLE when it is the name or a synonym of an
 * entry here — worked out when read (`specialtyIdsFor`), never stored, so adding a
 * synonym later makes older labels searchable with no data change. A label that
 * matches nothing stays on the profile, marked "not searched" on the staff form.
 *
 * Core lists general medicine only; a specialty MODULE adds its own
 * (`ModuleDefinition.doctorSpecialties`, ids prefixed by `config/modules.ts`), so core
 * names no specialty the platform builds for (CLAUDE.md §3). PURE.
 */
import { findTermEntry, searchTermEntries, type TermEntry } from "@/core/lib/term-search";

export type DoctorSpecialty = TermEntry & { problems: readonly string[] };

/** Ids are stored nowhere yet, but the patient app will filter by them: never rename one. */
export const GENERAL_SPECIALTY_CATALOG: readonly DoctorSpecialty[] = [
  {
    id: "general_physician",
    name: "General Physician",
    synonyms: ["GP", "Family Medicine", "Family Physician", "Family Doctor", "MBBS Doctor", "Aam Doctor", "جنرل فزیشن"],
    problems: ["fever", "bukhar", "flu", "cough", "khansi", "cold", "zukam", "weakness", "check up", "بخار"],
  },
  {
    id: "internal_medicine",
    name: "Internal Medicine",
    synonyms: ["Medical Specialist", "Physician", "Internist", "Medicine Specialist"],
    problems: ["high blood pressure", "blood pressure", "bp", "typhoid", "dengue", "malaria"],
  },
  {
    id: "pediatrician",
    name: "Pediatrician",
    synonyms: ["Paediatrician", "Child Specialist", "Children Doctor", "Child Doctor", "Bachon ka Doctor", "بچوں کا ڈاکٹر"],
    problems: ["baby fever", "child cough", "vaccination", "vaccine", "newborn", "teeka"],
  },
  {
    id: "gynecologist",
    name: "Gynecologist",
    synonyms: ["Gynaecologist", "Obstetrician & Gynecologist", "Obstetrician", "OB/GYN", "Lady Doctor", "Women Doctor", "گائناکالوجسٹ"],
    problems: ["pregnancy", "hamal", "periods", "menstrual", "pcos", "infertility", "delivery", "حمل"],
  },
  {
    id: "dermatologist",
    name: "Dermatologist",
    synonyms: ["Skin Specialist", "Skin Doctor", "Jild ka Doctor", "جلد کا ڈاکٹر"],
    problems: ["acne", "pimples", "daane", "rash", "eczema", "itching", "kharish", "hair fall", "pigmentation", "خارش"],
  },
  {
    id: "aesthetic_physician",
    name: "Aesthetic Physician",
    synonyms: ["Cosmetic Physician", "Aesthetician Doctor", "Cosmetologist"],
    problems: ["botox", "fillers", "wrinkles", "laser hair removal", "skin whitening"],
  },
  {
    id: "cardiologist",
    name: "Cardiologist",
    synonyms: ["Heart Specialist", "Heart Doctor", "Heart", "Dil", "Dil ka Doctor", "دل", "دل کا ڈاکٹر"],
    problems: ["chest pain", "seene mein dard", "palpitations", "heart attack", "دل کا درد"],
  },
  {
    id: "ent",
    name: "ENT Specialist",
    synonyms: ["ENT", "Ear Nose Throat", "Otolaryngologist", "Kaan Naak Gala", "کان ناک گلا"],
    problems: ["ear pain", "kaan dard", "sinus", "tonsils", "throat pain", "gala kharab", "hearing loss"],
  },
  {
    id: "eye",
    name: "Eye Specialist",
    synonyms: ["Ophthalmologist", "Eye Doctor", "Aankh ka Doctor", "آنکھوں کا ڈاکٹر"],
    problems: ["blurred vision", "nazar", "cataract", "motia", "glasses", "eye pain", "red eye"],
  },
  {
    id: "orthopedic",
    name: "Orthopedic Surgeon",
    synonyms: ["Orthopaedic Surgeon", "Orthopedic", "Bone Specialist", "Bone Doctor", "Haddi ka Doctor", "ہڈی کا ڈاکٹر"],
    problems: ["back pain", "kamar dard", "knee pain", "ghutnon ka dard", "fracture", "joint pain", "sports injury"],
  },
  {
    id: "general_surgeon",
    name: "General Surgeon",
    synonyms: ["Surgeon", "سرجن"],
    problems: ["hernia", "appendix", "gallbladder", "piles", "bawaseer", "lump"],
  },
  {
    id: "plastic_surgeon",
    name: "Plastic Surgeon",
    synonyms: ["Cosmetic Surgeon", "Reconstructive Surgeon"],
    problems: ["rhinoplasty", "nose job", "liposuction", "burns", "scar"],
  },
  {
    id: "neurologist",
    name: "Neurologist",
    synonyms: ["Nerve Specialist", "Brain Specialist", "Dimagh ka Doctor", "اعصاب"],
    problems: ["headache", "migraine", "sar dard", "fits", "epilepsy", "mirgi", "stroke", "falij", "numbness"],
  },
  {
    id: "psychiatrist",
    name: "Psychiatrist",
    synonyms: ["Mental Health Doctor", "Nafsiyati Doctor", "ماہر نفسیات"],
    problems: ["depression", "anxiety", "ghabrahat", "insomnia", "neend na aana", "stress", "OCD"],
  },
  {
    id: "psychologist",
    name: "Psychologist",
    synonyms: ["Therapist", "Counsellor", "Counselor", "Clinical Psychologist"],
    problems: ["therapy", "counselling", "relationship problems"],
  },
  {
    id: "gastroenterologist",
    name: "Gastroenterologist",
    synonyms: ["Stomach Specialist", "Pait ka Doctor", "Liver Specialist", "Hepatologist", "معدہ"],
    problems: ["stomach pain", "pait dard", "acidity", "tezabiat", "hepatitis", "yarqan", "jaundice", "constipation", "diarrhea"],
  },
  {
    id: "pulmonologist",
    name: "Pulmonologist",
    synonyms: ["Chest Specialist", "Lung Specialist", "Phephron ka Doctor", "پھیپھڑے"],
    problems: ["asthma", "dama", "breathlessness", "saans", "tb", "chronic cough"],
  },
  {
    id: "endocrinologist",
    name: "Endocrinologist",
    synonyms: ["Diabetes Specialist", "Diabetologist", "Hormone Specialist", "Sugar ka Doctor"],
    problems: ["diabetes", "sugar", "thyroid", "obesity", "شوگر"],
  },
  {
    id: "nephrologist",
    name: "Nephrologist",
    synonyms: ["Kidney Specialist", "Gurday ka Doctor", "گردے"],
    problems: ["kidney failure", "dialysis", "creatinine", "swelling feet"],
  },
  {
    id: "urologist",
    name: "Urologist",
    synonyms: ["Urine Specialist", "Masanay ka Doctor"],
    problems: ["kidney stone", "pathri", "urine infection", "prostate", "burning urine"],
  },
  {
    id: "oncologist",
    name: "Oncologist",
    synonyms: ["Cancer Specialist", "Cancer Doctor", "کینسر"],
    problems: ["cancer", "tumor", "chemotherapy", "chemo"],
  },
  {
    id: "rheumatologist",
    name: "Rheumatologist",
    synonyms: ["Arthritis Specialist", "Joints Specialist"],
    problems: ["arthritis", "gathiya", "gout", "lupus", "joint swelling"],
  },
  {
    id: "radiologist",
    name: "Radiologist",
    synonyms: ["Radiology"],
    problems: ["ultrasound", "x-ray", "ct scan", "mri"],
  },
  {
    id: "anesthetist",
    name: "Anesthetist",
    synonyms: ["Anaesthetist", "Anesthesiologist", "Pain Specialist"],
    problems: ["chronic pain", "pain management"],
  },
  {
    id: "physiotherapist",
    name: "Physiotherapist",
    synonyms: ["Physio", "Physical Therapist", "فزیو تھراپسٹ"],
    problems: ["neck pain", "gardan dard", "stiffness", "rehabilitation", "exercise therapy"],
  },
  {
    id: "nutritionist",
    name: "Nutritionist",
    synonyms: ["Dietitian", "Dietician", "Diet Specialist"],
    problems: ["weight loss", "wazan kam", "diet plan", "weight gain"],
  },
];

/** The general names, for the Specialties field's suggestions. */
export const GENERAL_SPECIALTY_NAMES: readonly string[] = GENERAL_SPECIALTY_CATALOG.map((s) => s.name);

/**
 * The whole list for a clinic: core's general entries (ids "general:…") and its
 * modules' (already prefixed by the registry, "dental:…"), modules first so a
 * dental clinic's own specialties come up before general medicine.
 */
export function specialtyCatalog(fromModules: readonly DoctorSpecialty[]): DoctorSpecialty[] {
  return [...fromModules, ...GENERAL_SPECIALTY_CATALOG.map((s) => ({ ...s, id: `general:${s.id}` }))];
}

/** The entry a doctor's label names (by name or synonym), if any. */
export function specialtyForLabel(
  label: string,
  catalog: readonly DoctorSpecialty[],
): DoctorSpecialty | undefined {
  return findTermEntry(label, catalog);
}

/** The searchable specialty ids of a doctor's labels, each once. */
export function specialtyIdsFor(labels: readonly string[], catalog: readonly DoctorSpecialty[]): string[] {
  const ids: string[] = [];
  for (const l of labels) {
    const hit = specialtyForLabel(l, catalog);
    if (hit && !ids.includes(hit.id)) ids.push(hit.id);
  }
  return ids;
}

/** Labels the patient app cannot search by — shown, marked "not searched". */
export function unsearchedSpecialties(labels: readonly string[], catalog: readonly DoctorSpecialty[]): string[] {
  return labels.filter((l) => !specialtyForLabel(l, catalog));
}

/** What a patient's search finds: by name, synonym, or a problem they describe. */
export function searchSpecialties(query: string, catalog: readonly DoctorSpecialty[]): DoctorSpecialty[] {
  return searchTermEntries(query, catalog);
}
