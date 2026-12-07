import type { DoctorTreatment } from "@/core/users/doctor-treatments";

/**
 * Treatments a dentist can list on their profile for patients (PA-CL-9). Synonyms
 * are how patients actually ask — abbreviations, everyday English, Roman Urdu and
 * Urdu — because that is what the patient app's search matches. The ids are stored
 * on doctors (prefixed "dental:"), so never rename one; add a new id instead.
 */
export const DENTAL_DOCTOR_TREATMENTS: readonly DoctorTreatment[] = [
  { id: "checkup", name: "Check-up & consultation", synonyms: ["checkup", "dental check up", "examination", "daant check", "معائنہ"] },
  { id: "scaling", name: "Scaling & polishing", synonyms: ["cleaning", "teeth cleaning", "tartar", "polishing", "daant saaf", "صفائی"] },
  { id: "filling", name: "Fillings", synonyms: ["filling", "cavity", "composite", "tooth colored filling", "masala", "bharai", "مصالحہ", "بھرائی"] },
  { id: "rct", name: "Root canal treatment", synonyms: ["RCT", "root canal", "endodontics", "nerve treatment", "rut canal", "روٹ کینال"] },
  { id: "extraction", name: "Tooth extraction", synonyms: ["extraction", "tooth removal", "pull tooth", "daant nikalna", "daant nikalwana", "دانت نکلوانا"] },
  { id: "wisdom_tooth", name: "Wisdom tooth removal", synonyms: ["wisdom tooth", "impacted tooth", "akal daarh", "عقل داڑھ"] },
  { id: "implant", name: "Dental implants", synonyms: ["implant", "implants", "tooth implant", "missing tooth", "امپلانٹ"] },
  { id: "crown_bridge", name: "Crowns & bridges", synonyms: ["crown", "cap", "bridge", "zirconia", "PFM", "کیپ"] },
  { id: "dentures", name: "Dentures", synonyms: ["denture", "false teeth", "nakli daant", "بتیسی", "نقلی دانت"] },
  { id: "braces", name: "Braces (orthodontics)", synonyms: ["braces", "orthodontics", "crooked teeth", "teeth straightening", "taar", "تار"] },
  { id: "aligners", name: "Clear aligners", synonyms: ["aligners", "invisible braces", "clear braces"] },
  { id: "whitening", name: "Teeth whitening", synonyms: ["whitening", "bleaching", "yellow teeth", "daant safaid", "دانت سفید"] },
  { id: "veneers", name: "Veneers", synonyms: ["veneer", "laminates"] },
  { id: "smile_design", name: "Smile makeover", synonyms: ["smile design", "cosmetic dentistry", "hollywood smile"] },
  { id: "gum_treatment", name: "Gum treatment", synonyms: ["periodontics", "gum disease", "bleeding gums", "pyorrhea", "masoorhay", "مسوڑھے"] },
  { id: "kids", name: "Children's dentistry", synonyms: ["pediatric dentistry", "kids dentist", "child dentist", "bachon ke daant", "بچوں کے دانت"] },
  { id: "xray", name: "Dental X-ray (OPG)", synonyms: ["x ray", "xray", "OPG", "panoramic", "ایکسرے"] },
  { id: "oral_surgery", name: "Oral surgery", synonyms: ["jaw surgery", "minor oral surgery", "cyst"] },
  { id: "tmj", name: "Jaw pain (TMJ) treatment", synonyms: ["TMJ", "jaw pain", "jabray ka dard", "جبڑے کا درد"] },
  { id: "night_guard", name: "Night guard / mouth guard", synonyms: ["night guard", "mouth guard", "teeth grinding", "bruxism"] },
  { id: "emergency", name: "Emergency dental care", synonyms: ["toothache", "tooth pain", "broken tooth", "daant dard", "دانت کا درد"] },
];
