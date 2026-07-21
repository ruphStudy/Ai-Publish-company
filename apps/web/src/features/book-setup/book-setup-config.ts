export interface BookSetupOption {
  value: string;
  label: string;
  description?: string;
}

export const bookSetupConfig = {
  languages: [
    { value: 'en', label: 'English' },
  ] satisfies BookSetupOption[],
  bookLengths: [
    { value: 'short', label: 'Short', description: 'Focused and concise.' },
    { value: 'standard', label: 'Standard', description: 'Balanced depth for most readers.' },
    { value: 'detailed', label: 'Detailed', description: 'Expanded coverage with more explanation.' },
  ] satisfies BookSetupOption[],
  targetAudiences: [
    { value: 'beginners', label: 'Beginners' },
    { value: 'professionals', label: 'Professionals' },
    { value: 'students', label: 'Students' },
    { value: 'business-owners', label: 'Business Owners' },
    { value: 'developers', label: 'Developers' },
  ] satisfies BookSetupOption[],
  writingStyles: [
    { value: 'professional', label: 'Professional' },
    { value: 'conversational', label: 'Conversational' },
    { value: 'educational', label: 'Educational' },
    { value: 'practical', label: 'Practical' },
    { value: 'story-based', label: 'Story Based' },
  ] satisfies BookSetupOption[],
} as const;
