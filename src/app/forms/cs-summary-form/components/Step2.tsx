
'use client';

import { useFormContext } from 'react-hook-form';
import type { FormValues } from '../schema';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormControl, FormField, FormItem, FormLabel, FormMessage, FormDescription } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { useEffect } from 'react';
import { GlossaryDialog } from '@/components/GlossaryDialog';
import { californiaCounties } from '@/lib/california-counties';
import { US_STATE_OPTIONS, normalizeUsStateCode } from '@/lib/us-states';
import { findCountyByCity } from '@/lib/california-cities';
import { useToast } from '@/hooks/use-toast';
import {
  CURRENT_LOCATION_HINT,
  CURRENT_LOCATION_LABEL,
  MCP_ADDRESS_HINT,
  MCP_ADDRESS_LABEL,
  resolveMcpMemberAddress,
} from '@/lib/mcp-member-address';

const locationOptions = ["Home", "Hospital", "Skilled Nursing", "Unhoused", "Sub-Acute", "Assisted Living", "Other"];
const UNKNOWN_VALUE = 'Unknown';

const pickFirstNonEmpty = (...values: unknown[]) => {
  for (const value of values) {
    const text = String(value ?? '').trim();
    if (text && text.toLowerCase() !== UNKNOWN_VALUE.toLowerCase()) return text;
  }
  return '';
};

const matchLocationOption = (raw: string) => {
  const normalized = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  if (!normalized) return '';
  const found = locationOptions.find(
    (option) => option.toLowerCase().replace(/[^a-z0-9]/g, '') === normalized
  );
  if (found) return found;
  if (normalized.includes('snf') || normalized.includes('skillednursing')) return 'Skilled Nursing';
  if (normalized.includes('subacute')) return 'Sub-Acute';
  if (normalized.includes('assistedliving') || normalized.includes('rcfe')) return 'Assisted Living';
  if (normalized.includes('homeless') || normalized.includes('unhoused')) return 'Unhoused';
  if (normalized.includes('hospital')) return 'Hospital';
  if (normalized.includes('home')) return 'Home';
  return '';
};

export default function Step2({ isAdminView = false }: { isAdminView?: boolean }) {
  const { control, watch, setValue, getValues, clearErrors } = useFormContext<FormValues>();
  const { toast } = useToast();
  
  const copyAddress = watch('copyAddress');
  const currentAddressFields = watch([
    'currentLocation',
    'currentLocationName',
    'currentAddress',
    'currentCity',
    'currentState',
    'currentZip',
    'currentCounty'
  ]);
  const currentLocation = watch('currentLocation');
  const customaryLocationType = watch('customaryLocationType');
  const customaryAddress = watch('customaryAddress');
  const customaryCity = watch('customaryCity');
  const customaryZip = watch('customaryZip');
  const customaryLocationName = watch('customaryLocationName');
  const currentCity = watch('currentCity');
  const currentSubacuteSelected = String(currentLocation || '').toLowerCase().replace(/[^a-z0-9]/g, '') === 'subacute';
  const customarySubacuteSelected = String(customaryLocationType || '').toLowerCase().replace(/[^a-z0-9]/g, '') === 'subacute';
  // Admin-only MCP Address for Member (portal users do not see Section 6A).
  const hasCustomaryMailingAddress = isAdminView && Boolean(String(customaryAddress || '').trim());

  // MIF / member snapshot fields stored on the application (source for Caspio Normal_Housing_*).
  const allFormValues = watch() as FormValues & Record<string, unknown>;
  const mifPushLocation = (() => {
    const resolved = resolveMcpMemberAddress(allFormValues);
    const locationType = pickFirstNonEmpty(
      allFormValues.memberCustomaryLocation,
      allFormValues.customaryLocationType,
      resolved.name
    );
    return {
      locationType,
      name: resolved.name || locationType,
      street: resolved.street,
      city: resolved.city,
      state: resolved.state,
      zip: resolved.zip,
      county: resolved.county,
      line: resolved.line,
      hasAny: resolved.hasAny || Boolean(locationType),
    };
  })();

  useEffect(() => {
    if (copyAddress) {
      setValue('customaryLocationType', getValues('currentLocation'));
      setValue('customaryLocationName', getValues('currentLocationName'));
      setValue('customaryAddress', getValues('currentAddress'));
      setValue('customaryCity', getValues('currentCity'));
      setValue('customaryState', getValues('currentState'));
      setValue('customaryZip', getValues('currentZip'));
      setValue('customaryCounty', getValues('currentCounty'));
      clearErrors(['customaryLocationType', 'customaryLocationName', 'customaryAddress', 'customaryCity', 'customaryState', 'customaryZip', 'customaryCounty']);
    }
  }, [copyAddress, ...currentAddressFields, getValues, setValue, clearErrors]);

  useEffect(() => {
    const normalizedCurrent = normalizeUsStateCode(getValues('currentState'));
    const normalizedCustomary = normalizeUsStateCode(getValues('customaryState'));
    if (normalizedCurrent !== (getValues('currentState') || '')) {
      setValue('currentState', normalizedCurrent);
    }
    if (normalizedCustomary !== (getValues('customaryState') || '')) {
      setValue('customaryState', normalizedCustomary);
    }
  }, [getValues, setValue]);

  useEffect(() => {
    // Clean legacy values from older records that allowed "Unknown".
    const unknown = UNKNOWN_VALUE.toLowerCase();
    const fields: Array<keyof FormValues> = [
      'currentLocation',
      'customaryLocationType',
      'currentAddress',
      'currentCity',
      'currentState',
      'currentZip',
      'currentCounty',
      'customaryAddress',
      'customaryCity',
      'customaryState',
      'customaryZip',
      'customaryCounty',
    ];
    const changed: Array<keyof FormValues> = [];
    for (const fieldName of fields) {
      const value = String(getValues(fieldName) || '').trim().toLowerCase();
      if (value === unknown) {
        setValue(fieldName, '' as FormValues[typeof fieldName]);
        changed.push(fieldName);
      }
    }
    if (changed.length > 0) {
      clearErrors(changed);
    }
  }, [getValues, setValue, clearErrors]);

  useEffect(() => {
    const county = findCountyByCity(String(currentCity || '').trim());
    if (!county) return;
    setValue('currentCounty', county);
    clearErrors('currentCounty');
  }, [currentCity, setValue, clearErrors]);

  useEffect(() => {
    if (copyAddress) return;
    const county = findCountyByCity(String(customaryCity || '').trim());
    if (!county) return;
    setValue('customaryCounty', county);
    clearErrors('customaryCounty');
  }, [customaryCity, copyAddress, setValue, clearErrors]);

  const copyCustomaryIntoCurrentAddress = () => {
    const nextLocation = String(getValues('customaryLocationType') || '').trim();
    const nextLocationName = String(getValues('customaryLocationName') || '').trim();
    const nextAddress = String(getValues('customaryAddress') || '').trim();
    const nextCity = String(getValues('customaryCity') || '').trim();
    const nextState = normalizeUsStateCode(getValues('customaryState'));
    const nextZip = String(getValues('customaryZip') || '').trim();
    const nextCounty = String(getValues('customaryCounty') || '').trim();

    // Avoid immediately mirroring current → 6A while we fill current from 6A.
    if (copyAddress) {
      setValue('copyAddress', false);
    }

    setValue('currentLocation', nextLocation as FormValues['currentLocation']);
    setValue('currentLocationName', nextLocationName);
    setValue('currentAddress', nextAddress);
    setValue('currentCity', nextCity);
    setValue('currentState', nextState);
    setValue('currentZip', nextZip);
    setValue('currentCounty', nextCounty);
    clearErrors([
      'currentLocation',
      'currentLocationName',
      'currentAddress',
      'currentCity',
      'currentState',
      'currentZip',
      'currentCounty',
    ]);
  };

  const resetCurrentAddressFields = () => {
    if (copyAddress) {
      // Clearing current while "same as current" is on would wipe 6A via the sync effect.
      setValue('copyAddress', false);
    }
    setValue('currentLocation', '' as FormValues['currentLocation']);
    setValue('currentLocationName', '');
    setValue('currentAddress', '');
    setValue('currentCity', '');
    setValue('currentState', '');
    setValue('currentZip', '');
    setValue('currentCounty', '');
    clearErrors([
      'currentLocation',
      'currentLocationName',
      'currentAddress',
      'currentCity',
      'currentState',
      'currentZip',
      'currentCounty',
    ]);
  };

  const resetCustomaryAddressFields = () => {
    if (copyAddress) {
      setValue('copyAddress', false);
    }
    setValue('customaryLocationType', '' as FormValues['customaryLocationType']);
    setValue('customaryLocationName', '');
    setValue('customaryAddress', '');
    setValue('customaryCity', '');
    setValue('customaryState', '');
    setValue('customaryZip', '');
    setValue('customaryCounty', '');
    clearErrors([
      'customaryLocationType',
      'customaryLocationName',
      'customaryAddress',
      'customaryCity',
      'customaryState',
      'customaryZip',
      'customaryCounty',
    ]);
  };

  const fillCustomaryFromMcpOrMifAddress = (opts?: { silent?: boolean }) => {
    const allValues = getValues() as FormValues & Record<string, unknown>;
    const nextLocation = matchLocationOption(pickFirstNonEmpty(allValues.memberCustomaryLocation));
    const nextAddress = pickFirstNonEmpty(
      allValues.memberCustomaryAddress,
      allValues.memberResidentialAddress,
      allValues.memberAddress,
      allValues.mifResidentialAddress,
      allValues.MIF_Residential_Address,
      allValues['Member Residential Address']
    );
    const nextCity = pickFirstNonEmpty(
      allValues.memberCustomaryCity,
      allValues.memberResidentialCity,
      allValues.memberCity,
      allValues.memberMailingCity,
      allValues.mifResidentialCity,
      allValues.MIF_Residential_City
    );
    const nextState = normalizeUsStateCode(
      pickFirstNonEmpty(
        allValues.memberCustomaryState,
        allValues.memberState,
        allValues.mifResidentialState,
        allValues.MIF_Residential_State,
        'CA'
      )
    );
    const nextZip = pickFirstNonEmpty(
      allValues.memberCustomaryZip,
      allValues.memberResidentialZip,
      allValues.memberZip,
      allValues.memberMailingZip,
      allValues.mifResidentialZip,
      allValues.MIF_Residential_Zip
    );
    const inferredCounty = findCountyByCity(nextCity) || '';
    const nextCounty = pickFirstNonEmpty(
      allValues.memberCustomaryCounty,
      allValues.memberCounty,
      inferredCounty
    );

    if (!nextAddress && !nextCity && !nextZip && !nextCounty && !nextState) {
      if (!opts?.silent) {
        toast({
          variant: 'destructive',
          title: 'No MIF address found',
          description:
            'This application does not have MIF residential address fields to copy into MCP Address for Member.',
        });
      }
      return false;
    }

    if (copyAddress) {
      setValue('copyAddress', false);
    }
    if (nextLocation) {
      setValue('customaryLocationType', nextLocation as FormValues['customaryLocationType']);
    } else if (!String(getValues('customaryLocationType') || '').trim()) {
      setValue('customaryLocationType', 'Home' as FormValues['customaryLocationType']);
    }
    setValue('customaryAddress', nextAddress);
    setValue('customaryCity', nextCity);
    setValue('customaryState', nextState);
    setValue('customaryZip', nextZip);
    setValue('customaryCounty', nextCounty);
    clearErrors([
      'customaryLocationType',
      'customaryAddress',
      'customaryCity',
      'customaryState',
      'customaryZip',
      'customaryCounty',
    ]);
    if (!opts?.silent) {
      toast({
        title: 'Filled from MIF address',
        description: 'MCP Address for Member was updated from the MIF residential address on this application.',
      });
    }
    return true;
  };

  // Admin: prefill MCP Address for Member once MIF snapshot lands (hydrate may finish after Step 2 mounts).
  const watchedMemberCustomaryAddress = watch('memberCustomaryAddress');
  const watchedMemberResidentialAddress = watch('memberResidentialAddress');
  useEffect(() => {
    if (!isAdminView) return;
    if (String(getValues('customaryAddress') || '').trim()) return;
    const hasMifStreet = Boolean(
      String(watchedMemberCustomaryAddress || '').trim() ||
        String(watchedMemberResidentialAddress || '').trim()
    );
    if (!hasMifStreet) return;
    fillCustomaryFromMcpOrMifAddress({ silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run when MIF street fields hydrate
  }, [isAdminView, watchedMemberCustomaryAddress, watchedMemberResidentialAddress]);
  
  const formatName = (value: string) => {
    if (!value) return '';
    const capitalizePiece = (piece: string) => {
      const trimmed = String(piece || '').trim();
      if (!trimmed) return '';
      // Preserve acronyms/abbreviations typed in uppercase (LA, SNF, UCLA, RCFE, etc.)
      if (/^[A-Z0-9]{2,5}$/.test(trimmed)) return trimmed;
      return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
    };
    const capitalizeWord = (word: string) =>
      String(word || '')
        .split('-')
        .map((hyphenPart) =>
          hyphenPart
            .split("'")
            .map((piece) => capitalizePiece(piece))
            .join("'")
        )
        .join('-');

    return String(value || '')
      .split(/\s+/)
      .map((word) => capitalizeWord(word))
      .join(' ');
  };
  
  const formatAddress = (value: string) => {
    if (!value) return '';
    if (/[a-zA-Z]/.test(value.charAt(0))) {
      return value.charAt(0).toUpperCase() + value.slice(1);
    }
    return value;
  };


  return (
    <div className="space-y-6">
      <div className="mb-3">
        <GlossaryDialog className="p-0 h-auto" />
      </div>
      <Card className="border-l-4 border-accent">
        <CardHeader>
          <CardTitle>Section 6: Current Location Information</CardTitle>
          <CardDescription>
            {isAdminView
              ? 'Current location plus MCP Address for Member (from MIF) for Caspio.'
              : 'Details about the member’s current residence.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-4 p-4 border rounded-md">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="font-medium">{CURRENT_LOCATION_LABEL}</h3>
                {isAdminView ? <p className="text-xs text-muted-foreground">{CURRENT_LOCATION_HINT}</p> : null}
              </div>
              <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-end">
                {hasCustomaryMailingAddress ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full sm:w-auto"
                    onClick={copyCustomaryIntoCurrentAddress}
                  >
                    Copy MCP Address into Current Address
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full sm:w-auto"
                  onClick={resetCurrentAddressFields}
                  title="Clear all Current Address fields so you can re-enter them"
                >
                  Reset Current Address
                </Button>
              </div>
            </div>
            {hasCustomaryMailingAddress ? (
              <p className="text-xs text-muted-foreground">
                MCP Address for Member has a street address. Use the button above to copy those fields here.
              </p>
            ) : null}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  control={control}
                  name="currentLocation"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Location Type <span className="text-destructive">*</span></FormLabel>
                       <Select onValueChange={field.onChange} value={field.value ?? ''}>
                            <FormControl>
                                <SelectTrigger>
                                    <SelectValue placeholder="e.g., Home, Hospital, SNF" />
                                </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                                {locationOptions.map(option => (
                                    <SelectItem key={option} value={option}>{option}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <FormDescription>e.g., Home, Hospital, SNF</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={control}
                  name="currentLocationName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Current Location Name {currentSubacuteSelected ? <span className="text-destructive">*</span> : '(if applicable)'}
                      </FormLabel>
                      <FormControl>
                        <Input {...field} value={field.value ?? ''} onChange={e => field.onChange(formatName(e.target.value))} />
                      </FormControl>
                      {currentSubacuteSelected && (
                        <FormDescription>Required when location type is Sub-Acute.</FormDescription>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
             </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField control={control} name="currentAddress" render={({ field }) => (
                <FormItem><FormLabel>Street Address <span className="text-destructive">*</span></FormLabel><FormControl><Input {...field} value={field.value ?? ''} onChange={e => field.onChange(formatAddress(e.target.value))} /></FormControl><FormMessage /></FormItem>
              )} />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField control={control} name="currentCity" render={({ field }) => (
                <FormItem><FormLabel>City <span className="text-destructive">*</span></FormLabel><FormControl><Input {...field} value={field.value ?? ''} onChange={e => field.onChange(formatName(e.target.value))} /></FormControl><FormMessage /></FormItem>
              )} />
              <FormField control={control} name="currentState" render={({ field }) => (
                <FormItem>
                  <FormLabel>State <span className="text-destructive">*</span></FormLabel>
                  <Select onValueChange={field.onChange} value={normalizeUsStateCode(field.value ?? '')}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Select state" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {US_STATE_OPTIONS.map((state) => (
                        <SelectItem key={state.code} value={state.code}>
                          {state.code} - {state.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )} />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField control={control} name="currentZip" render={({ field }) => (
                <FormItem><FormLabel>ZIP Code <span className="text-destructive">*</span></FormLabel><FormControl><Input {...field} value={field.value ?? ''} /></FormControl><FormMessage /></FormItem>
              )} />
               <FormField control={control} name="currentCounty" render={({ field }) => (
                <FormItem>
                  <FormLabel>County <span className="text-destructive">*</span></FormLabel>
                  <Select onValueChange={field.onChange} value={field.value ?? ''}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {californiaCounties.map((county) => (
                        <SelectItem key={county} value={county}>
                          {county}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )} />
            </div>
          </div>

          {isAdminView ? (
          <div>
            <div className="mb-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="font-medium">{MCP_ADDRESS_LABEL}</h3>
                <p className="text-xs text-muted-foreground">
                  {MCP_ADDRESS_HINT} Push to Caspio writes it to{' '}
                  <span className="font-mono">Normal_Housing_*</span>. Admin only — portal members do not
                  see this section.
                </p>
              </div>
              <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="w-full shrink-0 sm:w-auto"
                  onClick={() => fillCustomaryFromMcpOrMifAddress()}
                  title="Copy MIF residential address into the editable fields below"
                >
                  Use MIF location in form
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full shrink-0 sm:w-auto"
                  onClick={resetCustomaryAddressFields}
                  title="Clear all MCP Address for Member fields so you can re-enter them"
                >
                  Reset MCP Address
                </Button>
              </div>
            </div>

            <div className="mb-3 rounded-md border border-emerald-200 bg-emerald-50/70 px-3 py-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-emerald-950">MIF location → Caspio push</p>
                <p className="text-[11px] font-mono text-emerald-900/80">
                  Normal_Housing_Name / Street / City / State / Zip
                </p>
              </div>
              {mifPushLocation.hasAny ? (
                <div className="grid gap-2 text-sm text-emerald-950 sm:grid-cols-2">
                  <div>
                    <span className="text-[11px] uppercase tracking-wide text-emerald-800/80">
                      Normal_Housing_Name
                    </span>
                    <p className="font-medium">
                      {mifPushLocation.name || mifPushLocation.locationType || '—'}
                    </p>
                  </div>
                  <div>
                    <span className="text-[11px] uppercase tracking-wide text-emerald-800/80">
                      Location type
                    </span>
                    <p className="font-medium">{mifPushLocation.locationType || '—'}</p>
                  </div>
                  <div className="sm:col-span-2">
                    <span className="text-[11px] uppercase tracking-wide text-emerald-800/80">
                      Normal_Housing_Street
                    </span>
                    <p className="font-medium">{mifPushLocation.street || '—'}</p>
                  </div>
                  <div>
                    <span className="text-[11px] uppercase tracking-wide text-emerald-800/80">
                      Normal_Housing_City
                    </span>
                    <p className="font-medium">{mifPushLocation.city || '—'}</p>
                  </div>
                  <div>
                    <span className="text-[11px] uppercase tracking-wide text-emerald-800/80">
                      Normal_Housing_State
                    </span>
                    <p className="font-medium">{mifPushLocation.state || '—'}</p>
                  </div>
                  <div>
                    <span className="text-[11px] uppercase tracking-wide text-emerald-800/80">
                      Normal_Housing_Zip
                    </span>
                    <p className="font-medium">{mifPushLocation.zip || '—'}</p>
                  </div>
                  <div>
                    <span className="text-[11px] uppercase tracking-wide text-emerald-800/80">
                      County (Member_County when used)
                    </span>
                    <p className="font-medium">{mifPushLocation.county || '—'}</p>
                  </div>
                  {mifPushLocation.line ? (
                    <p className="sm:col-span-2 text-xs text-emerald-900/90">{mifPushLocation.line}</p>
                  ) : null}
                </div>
              ) : (
                <p className="text-sm text-amber-900">
                  No MIF member address on this application. Staff must enter it during the Kaiser portal
                  eligibility check (or in the fields below) before CS Summary can be pushed to Caspio.
                </p>
              )}
              {mifPushLocation.hasAny &&
              (String(customaryAddress || '').trim() !== String(mifPushLocation.street || '').trim() ||
                String(customaryCity || '').trim() !== String(mifPushLocation.city || '').trim() ||
                String(customaryZip || '').trim() !== String(mifPushLocation.zip || '').trim()) ? (
                <p className="text-xs text-amber-900">
                  Form fields below differ from the MIF location shown above. Push prefers staff /
                  form values when present; click <span className="font-medium">Use MIF location in form</span>{' '}
                  to align them.
                </p>
              ) : null}
            </div>

            <div className="p-4 border rounded-md space-y-4 border-sky-200 bg-sky-50/40">
              <p className="text-xs text-sky-950">
                Editable copy used on this CS Summary. Push to Caspio maps these to{' '}
                <span className="font-mono">Normal_Housing_Street / City / State / Zip</span>
                {customaryLocationName || customaryLocationType
                  ? ' and Normal_Housing_Name'
                  : ''}
                .
              </p>
                 <FormField
                    control={control}
                    name="copyAddress"
                    render={({ field }) => (
                        <FormItem className="flex flex-row items-start space-x-3 space-y-0">
                        <FormControl>
                            <Checkbox checked={field.value} onCheckedChange={(checked) => field.onChange(checked === true)} />
                        </FormControl>
                        <div className="space-y-1 leading-none">
                            <FormLabel>Same as current location</FormLabel>
                        </div>
                        </FormItem>
                    )}
                />
                <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <FormField
                          control={control}
                          name="customaryLocationType"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Location Type <span className="text-destructive">*</span></FormLabel>
                              <Select onValueChange={field.onChange} value={field.value ?? ''} disabled={copyAddress}>
                                    <FormControl>
                                        <SelectTrigger>
                                            <SelectValue />
                                        </SelectTrigger>
                                    </FormControl>
                                    <SelectContent>
                                        {locationOptions.map(option => (
                                            <SelectItem key={option} value={option}>{option}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                                 <FormDescription>e.g., Home, Hospital, SNF</FormDescription>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={control}
                          name="customaryLocationName"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>
                                Location Name {customarySubacuteSelected ? <span className="text-destructive">*</span> : '(if applicable)'}
                              </FormLabel>
                              <FormControl>
                                <Input
                                  {...field}
                                  value={field.value ?? ''}
                                  disabled={copyAddress}
                                  onChange={e => field.onChange(formatName(e.target.value))}
                                />
                              </FormControl>
                              {customarySubacuteSelected && (
                                <FormDescription>Required when location type is Sub-Acute.</FormDescription>
                              )}
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField control={control} name="customaryAddress" render={({ field }) => (
                          <FormItem><FormLabel>Street Address <span className="text-destructive">*</span></FormLabel><FormControl><Input {...field} value={field.value ?? ''} disabled={copyAddress} onChange={e => field.onChange(formatAddress(e.target.value))} /></FormControl><FormMessage /></FormItem>
                      )} />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <FormField control={control} name="customaryCity" render={({ field }) => (
                            <FormItem><FormLabel>City <span className="text-destructive">*</span></FormLabel><FormControl><Input {...field} value={field.value ?? ''} disabled={copyAddress} onChange={e => field.onChange(formatName(e.target.value))} /></FormControl><FormMessage /></FormItem>
                        )} />
                        <FormField control={control} name="customaryState" render={({ field }) => (
                            <FormItem>
                              <FormLabel>State <span className="text-destructive">*</span></FormLabel>
                              <Select
                                onValueChange={field.onChange}
                                value={normalizeUsStateCode(field.value ?? '')}
                                disabled={copyAddress}
                              >
                                <FormControl>
                                  <SelectTrigger>
                                    <SelectValue placeholder="Select state" />
                                  </SelectTrigger>
                                </FormControl>
                                <SelectContent>
                                  {US_STATE_OPTIONS.map((state) => (
                                    <SelectItem key={state.code} value={state.code}>
                                      {state.code} - {state.name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              <FormMessage />
                            </FormItem>
                        )} />
                    </div>
                     <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <FormField control={control} name="customaryZip" render={({ field }) => (
                            <FormItem><FormLabel>ZIP Code <span className="text-destructive">*</span></FormLabel><FormControl><Input {...field} value={field.value ?? ''} disabled={copyAddress} /></FormControl><FormMessage /></FormItem>
                        )} />
                         <FormField control={control} name="customaryCounty" render={({ field }) => (
                            <FormItem>
                              <FormLabel>County <span className="text-destructive">*</span></FormLabel>
                              <Select onValueChange={field.onChange} value={field.value ?? ''} disabled={copyAddress}>
                                <FormControl>
                                  <SelectTrigger>
                                    <SelectValue />
                                  </SelectTrigger>
                                </FormControl>
                                <SelectContent>
                                  {californiaCounties.map((county) => (
                                    <SelectItem key={county} value={county}>
                                      {county}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              <FormMessage />
                            </FormItem>
                        )} />
                    </div>
                </div>
            </div>
          </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
