/**
 * Treatments for core's GENERAL medical specialties (owner, 2026-12-09: "treatments
 * offered should follow the specialties, not only dental"). The pair of
 * `specialty-catalog.ts`: core lists general medicine there, so it lists that
 * medicine's treatments here; a specialty MODULE brings its own
 * (`ModuleDefinition.doctorTreatments`), and `config/modules.ts#doctorTreatmentsFor`
 * puts the two together. Core names no specialty the platform builds a module for.
 *
 * `specialties` are ids from GENERAL_SPECIALTY_CATALOG — the staff form suggests a
 * doctor the treatments of the specialties they have. The registry prefixes both
 * with "general:", as `specialtyCatalog` does the specialties; ids are stored on
 * doctors ("general:ecg"), so never rename one; add a new id.
 *
 * Synonyms are how patients ask — everyday English, Roman Urdu, Urdu — and no name
 * or synonym may belong to two treatments, here or in any module
 * (scripts/test-doctor-treatments.ts), or typing it would pick one at random. PURE.
 */
import type { DoctorTreatment } from "@/core/users/doctor-treatments";

export const GENERAL_DOCTOR_TREATMENTS: readonly DoctorTreatment[] = [
  // General practice and internal medicine
  { id: "general_checkup", name: "General check-up", synonyms: ["general checkup", "medical checkup", "physical exam", "routine checkup"], specialties: ["general_physician", "internal_medicine"] },
  { id: "fever_flu", name: "Fever, cough & flu", synonyms: ["fever treatment", "flu treatment", "cough treatment", "bukhar ka ilaj", "بخار کا علاج"], specialties: ["general_physician", "internal_medicine"] },
  { id: "bp_sugar_check", name: "BP & sugar check", synonyms: ["blood pressure check", "bp check", "sugar check", "شوگر چیک"], specialties: ["general_physician"] },
  { id: "wound_dressing", name: "Wound dressing & stitches", synonyms: ["dressing", "stitches", "patti", "پٹی"], specialties: ["general_physician", "general_surgeon"] },
  { id: "drip_injection", name: "Drips & injections", synonyms: ["drip", "iv drip", "injection", "drip lagwana", "ڈرپ"], specialties: ["general_physician", "internal_medicine"] },
  { id: "adult_vaccination", name: "Adult vaccination", synonyms: ["adult vaccine", "flu shot", "hepatitis b vaccine"], specialties: ["general_physician", "internal_medicine"] },
  { id: "diabetes", name: "Diabetes management", synonyms: ["diabetes", "sugar treatment", "sugar ka ilaj", "ذیابیطس"], specialties: ["internal_medicine", "endocrinologist", "general_physician"] },
  { id: "hypertension", name: "High blood pressure treatment", synonyms: ["hypertension", "high bp", "bp treatment", "بلڈ پریشر"], specialties: ["internal_medicine", "cardiologist", "general_physician"] },
  { id: "typhoid_dengue", name: "Typhoid, dengue & malaria", synonyms: ["typhoid treatment", "dengue treatment", "malaria treatment"], specialties: ["internal_medicine", "general_physician"] },

  // Children
  { id: "child_vaccination", name: "Child vaccination", synonyms: ["vaccination", "child vaccine", "teeka", "EPI", "ٹیکہ"], specialties: ["pediatrician"] },
  { id: "newborn_care", name: "Newborn care", synonyms: ["newborn checkup", "baby checkup", "baby jaundice"], specialties: ["pediatrician"] },
  { id: "child_growth", name: "Growth & nutrition check", synonyms: ["growth monitoring", "child growth", "child weight"], specialties: ["pediatrician", "nutritionist"] },
  { id: "child_illness", name: "Child fever & diarrhoea", synonyms: ["child fever", "diarrhea", "diarrhoea", "dast", "baby cough"], specialties: ["pediatrician"] },

  // Women's health
  { id: "antenatal", name: "Pregnancy care", synonyms: ["antenatal", "pregnancy checkup", "ANC", "hamal ka checkup"], specialties: ["gynecologist"] },
  { id: "delivery", name: "Normal & C-section delivery", synonyms: ["delivery", "normal delivery", "c section", "caesarean", "زچگی"], specialties: ["gynecologist"] },
  { id: "infertility", name: "Infertility treatment", synonyms: ["infertility", "IVF", "baby planning", "بے اولادی"], specialties: ["gynecologist", "urologist"] },
  { id: "pcos_periods", name: "PCOS & period problems", synonyms: ["pcos", "irregular periods", "period problems", "mahwari", "ماہواری"], specialties: ["gynecologist", "endocrinologist"] },
  { id: "pregnancy_scan", name: "Pregnancy ultrasound", synonyms: ["obstetric ultrasound", "baby scan"], specialties: ["gynecologist", "radiologist"] },
  { id: "family_planning", name: "Family planning", synonyms: ["contraception", "family planning advice", "IUD"], specialties: ["gynecologist"] },

  // Skin and appearance
  { id: "acne", name: "Acne & pimples treatment", synonyms: ["acne treatment", "pimples treatment", "daano ka ilaj", "کیل مہاسے"], specialties: ["dermatologist"] },
  { id: "eczema_itching", name: "Eczema, rash & itching", synonyms: ["eczema treatment", "skin allergy", "itching treatment", "kharish ka ilaj"], specialties: ["dermatologist"] },
  { id: "hair_fall", name: "Hair fall treatment", synonyms: ["hair loss", "baal girna", "alopecia", "بال گرنا"], specialties: ["dermatologist"] },
  { id: "pigmentation", name: "Pigmentation & melasma", synonyms: ["melasma", "dark spots", "chaiyan", "چھائیاں"], specialties: ["dermatologist", "aesthetic_physician"] },
  { id: "skin_infection", name: "Fungal & skin infections", synonyms: ["fungal infection", "ringworm", "daad", "scabies", "داد"], specialties: ["dermatologist"] },
  { id: "prp", name: "PRP therapy", synonyms: ["PRP", "platelet rich plasma"], specialties: ["dermatologist", "aesthetic_physician"] },
  { id: "botox", name: "Botox", synonyms: ["botox injection", "anti wrinkle injection"], specialties: ["aesthetic_physician", "dermatologist", "plastic_surgeon"] },
  { id: "fillers", name: "Dermal fillers", synonyms: ["fillers", "lip fillers", "filler"], specialties: ["aesthetic_physician", "plastic_surgeon"] },
  { id: "laser_hair_removal", name: "Laser hair removal", synonyms: ["laser hair", "hair removal laser"], specialties: ["aesthetic_physician", "dermatologist"] },
  { id: "chemical_peel", name: "Chemical peel", synonyms: ["peel", "skin peel"], specialties: ["aesthetic_physician", "dermatologist"] },
  { id: "hydrafacial", name: "HydraFacial", synonyms: ["hydra facial", "facial"], specialties: ["aesthetic_physician"] },
  { id: "skin_brightening", name: "Skin brightening", synonyms: ["skin whitening", "glutathione", "whitening injection"], specialties: ["aesthetic_physician"] },

  // Heart
  { id: "ecg", name: "ECG", synonyms: ["EKG", "electrocardiogram", "heart tracing"], specialties: ["cardiologist", "general_physician", "internal_medicine"] },
  { id: "echo", name: "Echocardiography", synonyms: ["echo", "heart ultrasound", "echocardiogram"], specialties: ["cardiologist"] },
  { id: "ett", name: "Exercise stress test (ETT)", synonyms: ["ETT", "stress test", "treadmill test"], specialties: ["cardiologist"] },
  { id: "angioplasty", name: "Angiography & angioplasty", synonyms: ["angiography", "angioplasty", "stent", "سٹنٹ"], specialties: ["cardiologist"] },
  { id: "heart_checkup", name: "Heart check-up", synonyms: ["cardiac checkup", "dil ka checkup", "دل کا چیک اپ"], specialties: ["cardiologist"] },

  // Ear, nose and throat
  { id: "ear_wax", name: "Ear wax removal", synonyms: ["ear cleaning", "ear wax", "kaan saaf", "کان کی صفائی"], specialties: ["ent", "general_physician"] },
  { id: "tonsils", name: "Tonsils treatment & surgery", synonyms: ["tonsils", "tonsillectomy", "gala kharab"], specialties: ["ent"] },
  { id: "sinus", name: "Sinus treatment", synonyms: ["sinusitis", "sinus", "nazla"], specialties: ["ent"] },
  { id: "hearing_test", name: "Hearing test", synonyms: ["audiometry", "kam sunai dena"], specialties: ["ent"] },
  { id: "ent_endoscopy", name: "Nose & throat endoscopy", synonyms: ["nasal endoscopy", "laryngoscopy"], specialties: ["ent"] },

  // Eyes
  { id: "eye_test", name: "Eye test & glasses", synonyms: ["eye checkup", "vision test", "nazar check", "glasses", "ainak", "عینک"], specialties: ["eye"] },
  { id: "cataract", name: "Cataract surgery", synonyms: ["cataract", "motia", "lens implant", "موتیا"], specialties: ["eye"] },
  { id: "lasik", name: "LASIK", synonyms: ["laser eye surgery", "specs removal"], specialties: ["eye"] },
  { id: "glaucoma", name: "Glaucoma treatment", synonyms: ["glaucoma", "kala motia", "eye pressure"], specialties: ["eye"] },
  { id: "squint", name: "Squint treatment", synonyms: ["squint", "crossed eyes", "bhengapan"], specialties: ["eye"] },

  // Bones, joints and rehabilitation
  { id: "fracture", name: "Fracture treatment & plaster", synonyms: ["fracture", "broken bone", "plaster", "haddi tootna", "ہڈی ٹوٹنا"], specialties: ["orthopedic"] },
  { id: "joint_replacement", name: "Knee & hip replacement", synonyms: ["knee replacement", "hip replacement", "joint replacement"], specialties: ["orthopedic"] },
  { id: "back_neck_pain", name: "Back & neck pain", synonyms: ["back pain", "neck pain", "kamar dard", "کمر درد"], specialties: ["orthopedic", "physiotherapist"] },
  { id: "arthroscopy", name: "Sports injuries & arthroscopy", synonyms: ["arthroscopy", "ligament injury", "ACL"], specialties: ["orthopedic"] },
  { id: "joint_injection", name: "Joint injections", synonyms: ["knee injection", "joint pain injection"], specialties: ["orthopedic", "rheumatologist"] },
  { id: "arthritis", name: "Arthritis treatment", synonyms: ["arthritis", "joint pain", "gathiya", "گٹھیا", "rheumatoid arthritis"], specialties: ["rheumatologist", "orthopedic"] },
  { id: "gout", name: "Gout & uric acid", synonyms: ["gout", "uric acid"], specialties: ["rheumatologist"] },
  { id: "lupus", name: "Lupus & autoimmune care", synonyms: ["lupus", "SLE", "autoimmune"], specialties: ["rheumatologist"] },
  { id: "physiotherapy", name: "Physiotherapy", synonyms: ["physio", "exercise therapy", "فزیوتھراپی"], specialties: ["physiotherapist"] },
  { id: "rehabilitation", name: "Stroke & injury rehabilitation", synonyms: ["rehabilitation", "post surgery rehab"], specialties: ["physiotherapist", "neurologist"] },

  // Surgery
  { id: "hernia", name: "Hernia surgery", synonyms: ["hernia", "hernia operation"], specialties: ["general_surgeon"] },
  { id: "gallbladder", name: "Gallbladder surgery", synonyms: ["gallbladder", "gall stones", "pittay ki pathri", "پتے کی پتھری"], specialties: ["general_surgeon"] },
  { id: "appendix", name: "Appendix surgery", synonyms: ["appendix", "appendectomy", "appendicitis"], specialties: ["general_surgeon"] },
  { id: "piles", name: "Piles & fissure treatment", synonyms: ["piles", "hemorrhoids", "fissure", "bawaseer", "بواسیر"], specialties: ["general_surgeon"] },
  { id: "lump_removal", name: "Cyst & lump removal", synonyms: ["lump removal", "cyst removal", "lipoma"], specialties: ["general_surgeon", "plastic_surgeon"] },
  { id: "circumcision", name: "Circumcision", synonyms: ["khatna", "ختنہ"], specialties: ["urologist", "general_surgeon"] },
  { id: "rhinoplasty", name: "Nose surgery (rhinoplasty)", synonyms: ["rhinoplasty", "nose job"], specialties: ["plastic_surgeon", "ent"] },
  { id: "liposuction", name: "Liposuction", synonyms: ["lipo", "fat removal"], specialties: ["plastic_surgeon"] },
  { id: "burns", name: "Burns treatment & skin grafts", synonyms: ["burns", "burn surgery", "skin graft"], specialties: ["plastic_surgeon"] },
  { id: "hair_transplant", name: "Hair transplant", synonyms: ["FUE", "hair transplantation", "baal lagwana"], specialties: ["plastic_surgeon", "dermatologist"] },
  { id: "cleft_repair", name: "Cleft lip & palate repair", synonyms: ["cleft lip", "cleft palate", "kata hont"], specialties: ["plastic_surgeon"] },
  { id: "anaesthesia", name: "Anaesthesia for surgery", synonyms: ["anesthesia", "anaesthesia", "behoshi", "بے ہوشی"], specialties: ["anesthetist"] },
  { id: "pain_management", name: "Pain management", synonyms: ["pain clinic", "nerve block", "chronic pain"], specialties: ["anesthetist"] },

  // Brain and mind
  { id: "migraine", name: "Headache & migraine treatment", synonyms: ["migraine", "headache", "sar dard", "سر درد"], specialties: ["neurologist"] },
  { id: "epilepsy", name: "Epilepsy (fits) treatment", synonyms: ["epilepsy", "fits", "seizures", "mirgi", "مرگی"], specialties: ["neurologist"] },
  { id: "stroke_care", name: "Stroke & paralysis care", synonyms: ["stroke", "paralysis", "falij", "فالج"], specialties: ["neurologist"] },
  { id: "nerve_tests", name: "EEG & nerve tests", synonyms: ["EEG", "NCS", "EMG", "nerve conduction"], specialties: ["neurologist"] },
  { id: "depression_anxiety", name: "Depression & anxiety treatment", synonyms: ["depression", "anxiety", "stress", "pareshani", "ڈپریشن"], specialties: ["psychiatrist", "psychologist"] },
  { id: "addiction", name: "Addiction treatment", synonyms: ["drug addiction", "nasha chorna", "rehab", "نشہ"], specialties: ["psychiatrist"] },
  { id: "sleep_problems", name: "Sleep problems", synonyms: ["insomnia", "neend na aana", "نیند"], specialties: ["psychiatrist", "neurologist"] },
  { id: "counselling", name: "Counselling & therapy", synonyms: ["counseling", "therapy", "CBT", "psychotherapy"], specialties: ["psychologist"] },
  { id: "child_behaviour", name: "Child behaviour & learning", synonyms: ["ADHD", "autism", "learning difficulty"], specialties: ["psychologist", "psychiatrist"] },
  { id: "family_counselling", name: "Couple & family counselling", synonyms: ["marriage counseling", "family therapy"], specialties: ["psychologist"] },

  // Stomach, lungs, hormones, kidneys
  { id: "endoscopy", name: "Endoscopy", synonyms: ["upper endoscopy", "gastroscopy", "camera test"], specialties: ["gastroenterologist"] },
  { id: "colonoscopy", name: "Colonoscopy", synonyms: ["lower endoscopy"], specialties: ["gastroenterologist"] },
  { id: "liver_hepatitis", name: "Liver & hepatitis treatment", synonyms: ["hepatitis", "hepatitis c", "fatty liver", "jaundice", "یرقان"], specialties: ["gastroenterologist", "internal_medicine"] },
  { id: "acidity_ulcer", name: "Acidity, ulcer & IBS", synonyms: ["acidity", "gastric ulcer", "IBS", "tezabiyat", "تیزابیت"], specialties: ["gastroenterologist", "general_physician"] },
  { id: "asthma", name: "Asthma treatment", synonyms: ["asthma", "dama", "saans phoolna", "دمہ"], specialties: ["pulmonologist"] },
  { id: "spirometry", name: "Lung function test", synonyms: ["spirometry", "PFT", "lung test"], specialties: ["pulmonologist"] },
  { id: "tb", name: "TB treatment", synonyms: ["tuberculosis", "TB", "tapedik", "ٹی بی"], specialties: ["pulmonologist"] },
  { id: "copd", name: "COPD & chronic cough", synonyms: ["COPD", "chronic cough", "smoker cough"], specialties: ["pulmonologist"] },
  { id: "thyroid", name: "Thyroid treatment", synonyms: ["thyroid", "hypothyroid", "goiter", "تھائیرائیڈ"], specialties: ["endocrinologist"] },
  { id: "weight_loss", name: "Weight loss treatment", synonyms: ["obesity", "weight loss", "motapa", "موٹاپا"], specialties: ["endocrinologist", "nutritionist"] },
  { id: "hormones", name: "Hormone problems", synonyms: ["hormonal imbalance", "growth hormone", "hormones"], specialties: ["endocrinologist"] },
  { id: "dialysis", name: "Dialysis", synonyms: ["hemodialysis", "ڈائلیسز"], specialties: ["nephrologist"] },
  { id: "kidney_care", name: "Kidney disease care", synonyms: ["kidney disease", "CKD", "kidney failure", "gurday", "گردے"], specialties: ["nephrologist"] },
  { id: "kidney_stones", name: "Kidney stone treatment", synonyms: ["kidney stones", "pathri", "lithotripsy", "ESWL", "گردے کی پتھری"], specialties: ["urologist"] },
  { id: "prostate", name: "Prostate treatment", synonyms: ["prostate", "enlarged prostate", "BPH"], specialties: ["urologist"] },
  { id: "urine_problems", name: "Urine problems & UTI", synonyms: ["UTI", "urine infection", "peshab ki takleef"], specialties: ["urologist", "nephrologist", "general_physician"] },

  // Cancer and imaging
  { id: "chemotherapy", name: "Chemotherapy", synonyms: ["chemo", "cancer treatment", "کینسر"], specialties: ["oncologist"] },
  { id: "cancer_screening", name: "Cancer screening", synonyms: ["cancer test", "breast cancer screening", "pap smear"], specialties: ["oncologist", "gynecologist"] },
  { id: "radiotherapy", name: "Radiotherapy", synonyms: ["radiation therapy", "radiation"], specialties: ["oncologist"] },
  { id: "general_xray", name: "General X-ray", synonyms: ["chest x ray", "digital x ray", "bone x ray"], specialties: ["radiologist"] },
  { id: "ultrasound", name: "Ultrasound", synonyms: ["sonography", "USG", "الٹراساؤنڈ"], specialties: ["radiologist", "gynecologist"] },
  { id: "ct_scan", name: "CT scan", synonyms: ["CT", "cat scan"], specialties: ["radiologist"] },
  { id: "mri", name: "MRI", synonyms: ["MRI scan", "magnetic resonance"], specialties: ["radiologist"] },

  // Diet
  { id: "diet_plan", name: "Diet plan", synonyms: ["diet chart", "meal plan", "khurak", "خوراک"], specialties: ["nutritionist"] },
];
