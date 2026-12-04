import { isAxiosError } from 'axios';

export function teamRequestError(error: unknown, fallback: string) {
    if (!isAxiosError<{ error_code: string }>(error)) return fallback;

    switch (error.response?.data?.error_code) {
        case 'TeamExists':
            return 'IP addresses must be unique. Check for duplicates.';
        case 'IpAddressInvalid':
            return 'Check the IP address or generated range.';
        default:
            return fallback;
    }
}
