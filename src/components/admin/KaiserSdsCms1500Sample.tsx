'use client';

import type { ReactNode } from 'react';
import type { Cms1500SampleFields } from '@/lib/kaiser-sds-cms1500';

function Box({
  n,
  label,
  children,
  className = '',
}: {
  n: string;
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`border border-orange-300 bg-white p-1.5 ${className}`}>
      <div className="text-[10px] font-semibold uppercase tracking-wide text-orange-800">
        {n}. {label}
      </div>
      <div className="mt-0.5 min-h-[1.25rem] font-mono text-xs text-slate-900">{children}</div>
    </div>
  );
}

function Check({ on, label }: { on: boolean; label: string }) {
  return (
    <span className="mr-2 inline-flex items-center gap-1">
      <span className="inline-flex h-3.5 w-3.5 items-center justify-center border border-slate-700 text-[10px] leading-none">
        {on ? 'X' : ''}
      </span>
      {label}
    </span>
  );
}

/** Filled CMS-1500 sample matching the SDS 837P claim for one member. */
export function KaiserSdsCms1500Sample({ sample }: { sample: Cms1500SampleFields }) {
  return (
    <div className="overflow-auto rounded-md border border-orange-400 bg-orange-50/40 p-3">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <div className="text-sm font-semibold">CMS-1500 sample — {sample.memberLabel}</div>
          <div className="text-xs text-muted-foreground">
            Client_ID2 {sample.clientId2 || '—'} · Payer {sample.payerName} ({sample.payerId}) ·
            fields match the 837P SDS file
          </div>
        </div>
      </div>

      <div className="grid gap-1 md:grid-cols-4">
        <Box n="1" label="Insurance type" className="md:col-span-2">
          <Check on={false} label="Medicare" />
          <Check on={sample.box1InsuranceType === 'MEDICAID'} label="Medicaid" />
          <Check on={false} label="Tricare" />
          <Check on={false} label="ChampVA" />
          <Check on={false} label="Group" />
          <Check on={false} label="FECA" />
          <Check on={false} label="Other" />
        </Box>
        <Box n="1a" label="Insured's ID">
          {sample.box1aInsuredId || '—'}
        </Box>
        <Box n="2" label="Patient's name">
          {sample.box2PatientName || '—'}
        </Box>
        <Box n="3" label="Patient DOB / sex">
          {sample.box3Dob || '—'} · {sample.box3Sex || '—'}
        </Box>
        <Box n="4" label="Insured's name">
          {sample.box4InsuredName || '—'}
        </Box>
        <Box n="5" label="Patient address" className="md:col-span-2">
          {sample.box5PatientAddress || '—'}
          <div>
            {sample.box5City || '—'}, {sample.box5State} {sample.box5Zip}
          </div>
        </Box>
        <Box n="6" label="Relationship">
          <Check on={sample.box6Relationship === 'SELF'} label="Self" />
        </Box>
        <Box n="7" label="Insured address" className="md:col-span-2">
          {sample.box7InsuredAddress || '—'}
          <div>
            {sample.box7City || '—'}, {sample.box7State} {sample.box7Zip}
          </div>
        </Box>
        <Box n="11d" label="Another health benefit plan?">
          <Check on={false} label="Yes" />
          <Check on={sample.box11dOtherPlan === 'NO'} label="No" />
        </Box>
        <Box n="12" label="Patient signature">
          {sample.box12Signature}
        </Box>
        <Box n="13" label="Insured signature">
          {sample.box13Signature}
        </Box>
        <Box n="21" label="Diagnosis">
          A. {sample.box21Diagnosis} · ICD {sample.box21IcdInd}
        </Box>
        <Box n="23" label="Prior authorization">
          {sample.box23PriorAuth || '—'}
        </Box>
      </div>

      <div className="mt-1 overflow-auto">
        <table className="w-full border-collapse border border-orange-300 bg-white text-xs">
          <thead>
            <tr className="bg-orange-100 text-left text-[10px] uppercase text-orange-900">
              <th className="border border-orange-300 p-1">24A From</th>
              <th className="border border-orange-300 p-1">24A To</th>
              <th className="border border-orange-300 p-1">24B POS</th>
              <th className="border border-orange-300 p-1">24D CPT / Mod</th>
              <th className="border border-orange-300 p-1">24E</th>
              <th className="border border-orange-300 p-1">24F Charge</th>
              <th className="border border-orange-300 p-1">24G Units</th>
              <th className="border border-orange-300 p-1">24H EPSDT</th>
              <th className="border border-orange-300 p-1">24I</th>
              <th className="border border-orange-300 p-1">24J Taxonomy</th>
            </tr>
          </thead>
          <tbody>
            <tr className="font-mono">
              <td className="border border-orange-300 p-1">{sample.box24aFrom}</td>
              <td className="border border-orange-300 p-1">{sample.box24aTo}</td>
              <td className="border border-orange-300 p-1">{sample.box24bPos}</td>
              <td className="border border-orange-300 p-1">
                {sample.box24dCpt} {sample.box24dModifier}
              </td>
              <td className="border border-orange-300 p-1">{sample.box24eDiagPointer}</td>
              <td className="border border-orange-300 p-1">{sample.box24fCharge}</td>
              <td className="border border-orange-300 p-1">{sample.box24gUnits}</td>
              <td className="border border-orange-300 p-1">{sample.box24hEpsdt || '\u00a0'}</td>
              <td className="border border-orange-300 p-1">{sample.box24iQualifier}</td>
              <td className="border border-orange-300 p-1">{sample.box24jTaxonomy}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="mt-1 grid gap-1 md:grid-cols-4">
        <Box n="25" label="Federal tax ID">
          {sample.box25TaxId} · EIN <Check on={sample.box25Ein === 'X'} label="" />
        </Box>
        <Box n="26" label="Patient account no.">
          {sample.box26PatientAccount || '—'}
        </Box>
        <Box n="27" label="Accept assignment">
          <Check on={sample.box27AcceptAssignment === 'YES'} label="Yes" />
          <Check on={false} label="No" />
        </Box>
        <Box n="28" label="Total charge">
          ${sample.box28TotalCharge}
        </Box>
        <Box n="29" label="Amount paid">
          {sample.box29AmountPaid ? `$${sample.box29AmountPaid}` : '\u00a0'}
        </Box>
        <Box n="31" label="Physician signature">
          {sample.box31Signature || '\u00a0'}
        </Box>
        <Box n="32" label="Service facility" className="md:col-span-2">
          {sample.box32FacilityName}
          <div>{sample.box32Address}</div>
          <div>{sample.box32CityStateZip}</div>
          <div>32A NPI {sample.box32aNpi}</div>
        </Box>
        <Box n="33" label="Billing provider" className="md:col-span-2">
          {sample.box33BillingName}
          <div>{sample.box33Address}</div>
          <div>{sample.box33CityStateZip}</div>
          <div>{sample.box33Phone}</div>
          <div>
            33A {sample.box33aNpi} · 33B {sample.box33bTaxonomy}
          </div>
        </Box>
      </div>
    </div>
  );
}
