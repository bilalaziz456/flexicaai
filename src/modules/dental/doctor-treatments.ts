import type { DoctorTreatment } from "@/core/users/doctor-treatments";

/**
 * Treatments a dentist can list on their profile for patients (PA-CL-9). Synonyms
 * are how patients actually ask — abbreviations, everyday English, Roman Urdu and
 * Urdu — because that is what the patient app's search matches. The ids are stored
 * on doctors (prefixed "dental:"), so never rename one; add a new id instead.
 * `specialties` are this module's specialty ids (doctor-specialties.ts): the staff
 * form suggests a doctor the treatments of their specialties.
 */
export const DENTAL_DOCTOR_TREATMENTS: readonly DoctorTreatment[] = [
  { id: "checkup", name: "Check-up & consultation", synonyms: ["checkup", "dental check up", "examination", "daant check", "معائنہ"], specialties: ["general_dentist", "pediatric_dentist", "oral_medicine"] },
  { id: "scaling", name: "Scaling & polishing", synonyms: ["cleaning", "teeth cleaning", "tartar", "polishing", "daant saaf", "صفائی"], specialties: ["general_dentist", "periodontist"] },
  { id: "filling", name: "Fillings", synonyms: ["filling", "cavity", "composite", "tooth colored filling", "masala", "bharai", "مصالحہ", "بھرائی"], specialties: ["general_dentist", "endodontist", "pediatric_dentist"] },
  { id: "rct", name: "Root canal treatment", synonyms: ["RCT", "root canal", "endodontics", "nerve treatment", "rut canal", "روٹ کینال"], specialties: ["endodontist", "general_dentist"] },
  { id: "extraction", name: "Tooth extraction", synonyms: ["extraction", "tooth removal", "pull tooth", "daant nikalna", "daant nikalwana", "دانت نکلوانا"], specialties: ["general_dentist", "oral_surgeon"] },
  { id: "wisdom_tooth", name: "Wisdom tooth removal", synonyms: ["wisdom tooth", "impacted tooth", "akal daarh", "عقل داڑھ"], specialties: ["oral_surgeon", "general_dentist"] },
  { id: "implant", name: "Dental implants", synonyms: ["implant", "implants", "tooth implant", "missing tooth", "امپلانٹ"], specialties: ["implantologist", "prosthodontist", "oral_surgeon"] },
  { id: "crown_bridge", name: "Crowns & bridges", synonyms: ["crown", "cap", "bridge", "zirconia", "PFM", "کیپ"], specialties: ["prosthodontist", "general_dentist", "cosmetic_dentist"] },
  { id: "dentures", name: "Dentures", synonyms: ["denture", "false teeth", "nakli daant", "بتیسی", "نقلی دانت"], specialties: ["prosthodontist", "general_dentist"] },
  { id: "braces", name: "Braces (orthodontics)", synonyms: ["braces", "orthodontics", "crooked teeth", "teeth straightening", "taar", "تار"], specialties: ["orthodontist"] },
  { id: "aligners", name: "Clear aligners", synonyms: ["aligners", "invisible braces", "clear braces"], specialties: ["orthodontist", "cosmetic_dentist"] },
  { id: "whitening", name: "Teeth whitening", synonyms: ["whitening", "bleaching", "yellow teeth", "daant safaid", "دانت سفید"], specialties: ["cosmetic_dentist", "general_dentist"] },
  { id: "veneers", name: "Veneers", synonyms: ["veneer", "laminates"], specialties: ["cosmetic_dentist", "prosthodontist"] },
  { id: "smile_design", name: "Smile makeover", synonyms: ["smile design", "cosmetic dentistry", "hollywood smile"], specialties: ["cosmetic_dentist"] },
  { id: "gum_treatment", name: "Gum treatment", synonyms: ["periodontics", "gum disease", "bleeding gums", "pyorrhea", "masoorhay", "مسوڑھے"], specialties: ["periodontist", "general_dentist"] },
  { id: "kids", name: "Children's dentistry", synonyms: ["pediatric dentistry", "kids dentist", "child dentist", "bachon ke daant", "بچوں کے دانت"], specialties: ["pediatric_dentist"] },
  { id: "xray", name: "Dental X-ray (OPG)", synonyms: ["x ray", "xray", "OPG", "panoramic", "ایکسرے"], specialties: ["general_dentist", "oral_medicine", "oral_surgeon"] },
  { id: "oral_surgery", name: "Oral surgery", synonyms: ["jaw surgery", "minor oral surgery", "cyst"], specialties: ["oral_surgeon"] },
  { id: "tmj", name: "Jaw pain (TMJ) treatment", synonyms: ["TMJ", "jaw pain", "jabray ka dard", "جبڑے کا درد"], specialties: ["oral_medicine", "oral_surgeon", "prosthodontist"] },
  { id: "night_guard", name: "Night guard / mouth guard", synonyms: ["night guard", "mouth guard", "teeth grinding", "bruxism"], specialties: ["prosthodontist", "general_dentist"] },
  { id: "emergency", name: "Emergency dental care", synonyms: ["toothache", "tooth pain", "broken tooth", "daant dard", "دانت کا درد"], specialties: ["general_dentist", "endodontist"] },
];
