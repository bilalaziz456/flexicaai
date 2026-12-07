import type { DoctorSpecialty } from "@/core/users/specialty-catalog";

/**
 * Dental specialties for the fixed list the patient app searches (PA-CL-5), with the
 * names patients use (English, Roman Urdu, Urdu) and the problems they describe. A
 * doctor's typed label is searchable when it is a name or a synonym here. Ids are
 * prefixed "dental:" by the registry — never rename one.
 */
export const DENTAL_DOCTOR_SPECIALTIES: readonly DoctorSpecialty[] = [
  {
    id: "general_dentist",
    name: "General Dentist",
    synonyms: ["Dentist", "Dental Surgeon", "BDS Doctor", "Daanton ka Doctor", "Daant ka Doctor", "دانتوں کا ڈاکٹر"],
    problems: ["toothache", "daant dard", "cavity", "keera", "tooth pain", "دانت کا درد"],
  },
  {
    id: "orthodontist",
    name: "Orthodontist",
    synonyms: ["Braces Specialist", "Orthodontics", "Taar ka Doctor"],
    problems: ["braces", "crooked teeth", "tedhe daant", "aligners", "gap in teeth"],
  },
  {
    id: "endodontist",
    name: "Endodontist",
    synonyms: ["Root Canal Specialist", "RCT Specialist", "Endodontics"],
    problems: ["root canal", "rct", "sensitive tooth", "tooth infection"],
  },
  {
    id: "periodontist",
    name: "Periodontist",
    synonyms: ["Gum Specialist", "Periodontics", "Masoorhon ka Doctor"],
    problems: ["bleeding gums", "gum disease", "pyorrhea", "loose teeth", "bad breath"],
  },
  {
    id: "prosthodontist",
    name: "Prosthodontist",
    synonyms: ["Prosthodontics", "Denture Specialist"],
    problems: ["dentures", "false teeth", "nakli daant", "crowns", "bridges", "missing teeth"],
  },
  {
    id: "oral_surgeon",
    name: "Oral & Maxillofacial Surgeon",
    synonyms: ["Oral Surgeon", "Maxillofacial Surgeon", "OMFS", "Jaw Surgeon"],
    problems: ["wisdom tooth", "akal daarh", "jaw fracture", "tooth extraction", "cyst"],
  },
  {
    id: "pediatric_dentist",
    name: "Pediatric Dentist",
    synonyms: ["Paediatric Dentist", "Kids Dentist", "Children's Dentist", "Child Dentist", "Bachon ke Daanton ka Doctor"],
    problems: ["child toothache", "milk teeth", "baby teeth", "doodh ke daant"],
  },
  {
    id: "cosmetic_dentist",
    name: "Cosmetic Dentist",
    synonyms: ["Aesthetic Dentist", "Smile Designer", "Cosmetic Dentistry"],
    problems: ["teeth whitening", "veneers", "smile makeover", "yellow teeth"],
  },
  {
    id: "implantologist",
    name: "Implantologist",
    synonyms: ["Implant Specialist", "Dental Implant Specialist", "Implantology"],
    problems: ["dental implants", "implant", "missing tooth"],
  },
  {
    id: "oral_medicine",
    name: "Oral Medicine Specialist",
    synonyms: ["Oral Medicine", "Oral Physician"],
    problems: ["mouth ulcers", "chaalay", "oral lesions", "burning mouth"],
  },
];
