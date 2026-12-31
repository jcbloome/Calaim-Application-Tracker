/**
 * Mothballed until the plans tell us how members must submit this form.
 * Kaiser already authorized a member without it. Keep the form source so it
 * can be reinstalled by flipping this flag.
 */
export const DECLARATION_OF_ELIGIBILITY_MOTHBALLED = true;

export const DECLARATION_OF_ELIGIBILITY_TITLE = 'Declaration of Eligibility';

export function isDeclarationOfEligibilityRequired(): boolean {
  return !DECLARATION_OF_ELIGIBILITY_MOTHBALLED;
}

export function isDeclarationOfEligibilityName(name: unknown): boolean {
  return String(name || '').trim().toLowerCase() === 'declaration of eligibility';
}
