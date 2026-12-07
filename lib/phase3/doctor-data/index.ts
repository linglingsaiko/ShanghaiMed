// 医生库静态注册表：将 28 个科室 category JSON 以静态 import 方式打包进 serverless bundle。
// 采用静态 import（而非 fs 相对路径读取），确保 Vercel 部署时 webpack/turbopack 能正确
// 追踪并打包这些数据文件；数据源与 Python 后端一致（lib/doctor_data 增强版优先，根目录回退）。
import type { DoctorDatabase, DoctorRecord } from "../types";

import cardiac_surgery from "./cardiac_surgery.json";
import cardiology from "./cardiology.json";
import dental from "./dental.json";
import dermatology from "./dermatology.json";
import endocrinology from "./endocrinology.json";
import ent from "./ent.json";
import gastroenterology from "./gastroenterology.json";
import general_surgery from "./general_surgery.json";
import gynecology from "./gynecology.json";
import hematology from "./hematology.json";
import hepatobiliary from "./hepatobiliary.json";
import hepatology from "./hepatology.json";
import infectious from "./infectious.json";
import nephrology from "./nephrology.json";
import neurology from "./neurology.json";
import neurosurgery from "./neurosurgery.json";
import obstetrics from "./obstetrics.json";
import oncology_medical from "./oncology_medical.json";
import oncology_surgery from "./oncology_surgery.json";
import ophthalmology from "./ophthalmology.json";
import orthopedics from "./orthopedics.json";
import psychiatry from "./psychiatry.json";
import respiratory from "./respiratory.json";
import rheumatology from "./rheumatology.json";
import tcm from "./tcm.json";
import thoracic from "./thoracic.json";
import urology from "./urology.json";
import vascular from "./vascular.json";

export const DOCTOR_DATA: Record<string, DoctorDatabase> = {
  cardiac_surgery: cardiac_surgery as unknown as DoctorDatabase,
  cardiology: cardiology as unknown as DoctorDatabase,
  dental: dental as unknown as DoctorDatabase,
  dermatology: dermatology as unknown as DoctorDatabase,
  endocrinology: endocrinology as unknown as DoctorDatabase,
  ent: ent as unknown as DoctorDatabase,
  gastroenterology: gastroenterology as unknown as DoctorDatabase,
  general_surgery: general_surgery as unknown as DoctorDatabase,
  gynecology: gynecology as unknown as DoctorDatabase,
  hematology: hematology as unknown as DoctorDatabase,
  hepatobiliary: hepatobiliary as unknown as DoctorDatabase,
  hepatology: hepatology as unknown as DoctorDatabase,
  infectious: infectious as unknown as DoctorDatabase,
  nephrology: nephrology as unknown as DoctorDatabase,
  neurology: neurology as unknown as DoctorDatabase,
  neurosurgery: neurosurgery as unknown as DoctorDatabase,
  obstetrics: obstetrics as unknown as DoctorDatabase,
  oncology_medical: oncology_medical as unknown as DoctorDatabase,
  oncology_surgery: oncology_surgery as unknown as DoctorDatabase,
  ophthalmology: ophthalmology as unknown as DoctorDatabase,
  orthopedics: orthopedics as unknown as DoctorDatabase,
  psychiatry: psychiatry as unknown as DoctorDatabase,
  respiratory: respiratory as unknown as DoctorDatabase,
  rheumatology: rheumatology as unknown as DoctorDatabase,
  tcm: tcm as unknown as DoctorDatabase,
  thoracic: thoracic as unknown as DoctorDatabase,
  urology: urology as unknown as DoctorDatabase,
  vascular: vascular as unknown as DoctorDatabase,
};

export const DOCTOR_CATEGORIES = Object.keys(DOCTOR_DATA) as string[];

/** 读取单个科室的医生库；category 不存在时返回空数组（与 Python load_doctors 一致）。 */
export function loadDoctors(category: string): DoctorRecord[] {
  const db = DOCTOR_DATA[category];
  if (!db || !Array.isArray(db.doctors)) return [];
  return db.doctors.filter((d): d is DoctorRecord => {
    return !!d && typeof d === "object" && typeof d.name === "string";
  });
}
