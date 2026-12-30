'use client';

import React from 'react';
import { PrintableFormLayout } from './PrintableFormLayout';
import { CHANGE_IN_CONDITION_FORM_TITLE } from '@/lib/change-in-condition-form';

interface PrintableChangeInConditionFormProps {
  memberName?: string;
  memberMrn?: string;
  applicationId?: string;
  showPrintButton?: boolean;
  language?: 'en' | 'es' | 'vi';
}

const copy = {
  en: {
    title: CHANGE_IN_CONDITION_FORM_TITLE,
    subtitle: 'Required for every SNF Diversion application',
    whoTitle: 'Who must complete this form',
    whoBody:
      'This form must be completed and signed by a care professional, such as the member’s primary physician, hospice nurse, nurse practitioner, or other treating clinician. Family members, the member, and RCFE or ARF administrators cannot complete or sign this form.',
    memberName: 'Member name',
    mrn: 'Medical record number',
    dob: 'Date of birth',
    location: 'Current location',
    changeDate: 'Date of the change in circumstance or medical condition',
    changePrompt:
      'Describe the new change in circumstance or medical condition. Include the diagnoses, functional decline, or other clinical facts that changed.',
    riskPrompt:
      'Explain why this change puts the member at imminent risk of SNF admission within 90 days without Assisted Living Facility Transitions support. Base this on the medical record and your professional assessment.',
    alfPrompt:
      'If the member already lives in an RCFE or ARF, describe the new change that now puts the member at imminent 90-day risk of SNF admission. Meeting the general nursing facility level of care is not enough.',
    ihssPrompt:
      'If the member lives at home or in subsidized housing, state whether authorized or available IHSS can reliably meet ADL and IADL needs, and why remaining at home is or is not safe.',
    attestTitle: 'Care professional attestation',
    attest1: 'I am a treating care professional for this member.',
    attest2: 'I completed this form from the member’s clinical condition and medical record.',
    attest3: 'This form was not completed by a family member, the member, or an RCFE or ARF administrator.',
    signerName: 'Care professional name',
    role: 'Professional role (for example, primary physician or hospice nurse)',
    license: 'License or NPI',
    organization: 'Organization',
    phone: 'Phone',
    email: 'Email',
    signature: 'Signature',
    date: 'Date',
  },
  es: {
    title: 'Cambio documentado de circunstancia o condición médica',
    subtitle: 'Obligatorio para toda solicitud de Desviación de SNF',
    whoTitle: 'Quién debe completar este formulario',
    whoBody:
      'Este formulario debe ser completado y firmado por un profesional de la salud, como el médico de cabecera, una enfermera de hospicio, un enfermero practicante u otro clínico tratante. Los familiares, el miembro y los administradores del RCFE o ARF no pueden completar ni firmar este formulario.',
    memberName: 'Nombre del miembro',
    mrn: 'Número de registro médico',
    dob: 'Fecha de nacimiento',
    location: 'Ubicación actual',
    changeDate: 'Fecha del cambio de circunstancia o condición médica',
    changePrompt:
      'Describa el nuevo cambio de circunstancia o condición médica. Incluya los diagnósticos, el deterioro funcional u otros hechos clínicos que cambiaron.',
    riskPrompt:
      'Explique por qué este cambio pone al miembro en riesgo inminente de ingreso a un SNF en 90 días sin el apoyo de Transiciones a Vida Asistida. Base esto en el expediente médico y en su evaluación profesional.',
    alfPrompt:
      'Si el miembro ya vive en un RCFE o ARF, describa el nuevo cambio que ahora lo pone en riesgo inminente de ingreso a SNF en 90 días. Cumplir el nivel general de atención de un centro de enfermería no es suficiente.',
    ihssPrompt:
      'Si el miembro vive en casa o en vivienda subsidiada, indique si el IHSS autorizado o disponible puede cubrir de manera confiable las necesidades de ADL e IADL, y por qué permanecer en casa es o no es seguro.',
    attestTitle: 'Declaración del profesional de la salud',
    attest1: 'Soy un profesional de la salud tratante de este miembro.',
    attest2: 'Completé este formulario con base en la condición clínica y el expediente médico del miembro.',
    attest3: 'Este formulario no fue completado por un familiar, el miembro, ni un administrador de RCFE o ARF.',
    signerName: 'Nombre del profesional de la salud',
    role: 'Función profesional (por ejemplo, médico de cabecera o enfermera de hospicio)',
    license: 'Licencia o NPI',
    organization: 'Organización',
    phone: 'Teléfono',
    email: 'Correo electrónico',
    signature: 'Firma',
    date: 'Fecha',
  },
  vi: {
    title: 'Ghi nhan thay doi hoan canh hoac tinh trang y te',
    subtitle: 'Bat buoc cho moi ho so Chuyen huong SNF',
    whoTitle: 'Ai phai hoan tat mau nay',
    whoBody:
      'Mau nay phai do chuyen gia cham soc hoan tat va ky, vi du bac si chinh, y ta hospice, y ta hanh nghe, hoac bac si dieu tri khac. Gia dinh, thanh vien, va quan tri RCFE hoac ARF khong duoc hoan tat hay ky mau nay.',
    memberName: 'Ten thanh vien',
    mrn: 'So ho so y te',
    dob: 'Ngay sinh',
    location: 'Noi o hien tai',
    changeDate: 'Ngay thay doi hoan canh hoac tinh trang y te',
    changePrompt:
      'Mo ta thay doi hoan canh hoac tinh trang y te moi. Neu chan doan, suy giam chuc nang, hoac su kien lam sang khac da thay doi.',
    riskPrompt:
      'Giai thich vi sao thay doi nay khien thanh vien co nguy co sap phai vao SNF trong 90 ngay neu khong co ho tro Chuyen tiep Song ho tro. Dua tren ho so y te va danh gia chuyen mon cua ban.',
    alfPrompt:
      'Neu thanh vien da song tai RCFE hoac ARF, mo ta thay doi moi khien thanh vien co nguy co vao SNF trong 90 ngay. Chi dat muc cham soc co so dieu duong la chua du.',
    ihssPrompt:
      'Neu thanh vien song tai nha hoac nha o tro cap, cho biet IHSS duoc chap thuan hoac co san co the dap ung on dinh nhu cau ADL va IADL hay khong, va vi sao o nha an toan hoac khong an toan.',
    attestTitle: 'Xac nhan cua chuyen gia cham soc',
    attest1: 'Toi la chuyen gia cham soc dang dieu tri cho thanh vien nay.',
    attest2: 'Toi hoan tat mau nay dua tren tinh trang lam sang va ho so y te cua thanh vien.',
    attest3: 'Mau nay khong do gia dinh, thanh vien, hay quan tri RCFE hoac ARF hoan tat.',
    signerName: 'Ten chuyen gia cham soc',
    role: 'Vai tro chuyen mon (vi du bac si chinh hoac y ta hospice)',
    license: 'Giay phep hoac NPI',
    organization: 'To chuc',
    phone: 'Dien thoai',
    email: 'Email',
    signature: 'Chu ky',
    date: 'Ngay',
  },
} as const;

function Line({ label, value }: { label: string; value?: string }) {
  return (
    <p>
      <span className="font-medium">{label}: </span>
      {value ? (
        <span>{value}</span>
      ) : (
        <span className="inline-block border-b border-gray-400 print:border-black min-w-[12rem] align-baseline">
          &nbsp;
        </span>
      )}
    </p>
  );
}

function Narrative({ prompt }: { prompt: string }) {
  return (
    <div className="space-y-2">
      <p className="font-medium">{prompt}</p>
      <div className="space-y-2">
        <div className="h-6 border-b border-gray-400 print:border-black" />
        <div className="h-6 border-b border-gray-400 print:border-black" />
        <div className="h-6 border-b border-gray-400 print:border-black" />
        <div className="h-6 border-b border-gray-400 print:border-black" />
      </div>
    </div>
  );
}

export function PrintableChangeInConditionForm({
  memberName,
  memberMrn,
  applicationId,
  showPrintButton = true,
  language = 'en',
}: PrintableChangeInConditionFormProps) {
  const text = copy[language];

  return (
    <PrintableFormLayout
      title={text.title}
      subtitle={text.subtitle}
      formType="generic"
      applicationData={{ id: applicationId }}
      showPrintButton={showPrintButton}
    >
      <div className="space-y-5 text-sm print:text-xs">
        <div className="rounded-md border border-amber-300 bg-amber-50 p-3 print:border-black print:bg-white">
          <p className="font-semibold">{text.whoTitle}</p>
          <p className="mt-1">{text.whoBody}</p>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Line label={text.memberName} value={memberName} />
          <Line label={text.mrn} value={memberMrn} />
          <Line label={text.dob} />
          <Line label={text.location} />
          <Line label={text.changeDate} />
        </div>

        <Narrative prompt={text.changePrompt} />
        <Narrative prompt={text.riskPrompt} />
        <Narrative prompt={text.alfPrompt} />
        <Narrative prompt={text.ihssPrompt} />

        <div className="space-y-2">
          <p className="font-semibold">{text.attestTitle}</p>
          {[text.attest1, text.attest2, text.attest3].map((item) => (
            <div key={item} className="flex items-start gap-2">
              <span className="mt-0.5 inline-block h-4 w-4 shrink-0 border border-gray-400 print:border-black" />
              <span>{item}</span>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Line label={text.signerName} />
          <Line label={text.role} />
          <Line label={text.license} />
          <Line label={text.organization} />
          <Line label={text.phone} />
          <Line label={text.email} />
          <Line label={text.signature} />
          <Line label={text.date} />
        </div>
      </div>
    </PrintableFormLayout>
  );
}
