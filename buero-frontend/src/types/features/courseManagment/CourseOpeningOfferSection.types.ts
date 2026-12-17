import type { CurrencySymbol } from '@/types/features/courseManagment/CoursePricing.types';

export type CourseOpeningOfferSectionProps = {
  openingPrice: string;
  openingSeats: string;
  currencySymbol: CurrencySymbol;
  priceError?: string;
  seatsError?: string;
  disabled?: boolean;
  onChangeOpeningPrice: (value: string) => void;
  onChangeOpeningSeats: (value: string) => void;
};
