import {apiRequest} from './api';
import type {AuthResponse, Locale, User} from './types';

export type UserUpdate = {
  full_name?: string | null;
  phone?: string | null;
  phone_public?: boolean;
  locale?: string;
  language_preference?: Locale;
  nationality?: string | null;
  country_of_residence?: string | null;
  has_dual_citizenship?: boolean | null;
  account_type?: 'individual' | 'company';
  company_name?: string | null;
  company_about?: string | null;
  company_website?: string | null;
  company_address?: string | null;
};

export async function updateMe(updates: UserUpdate): Promise<User> {
  return apiRequest<User>('/auth/me', {
    method: 'PATCH',
    body: updates,
    authenticated: true,
  });
}

export async function requestMagicLink(
  email: string,
  locale: Locale,
  nextPath?: string | null
): Promise<void> {
  await apiRequest('/auth/magic-link/request', {
    method: 'POST',
    body: {email, locale, next_path: nextPath || null},
    authenticated: false
  });
}

export async function verifyMagicLink(
  token: string,
  locale: Locale
): Promise<AuthResponse> {
  // The backend sets auth cookies directly on this response — nothing
  // for the client to store.
  return apiRequest<AuthResponse>('/auth/magic-link/verify', {
    method: 'POST',
    body: {token, locale},
    authenticated: false
  });
}

export async function startGoogleLogin(
  locale: Locale,
  nextPath?: string | null
): Promise<string> {
  const query = new URLSearchParams({locale});
  if (nextPath) query.set('next_path', nextPath);
  const response = await apiRequest<{authorization_url: string}>(
    `/auth/google/login?${query.toString()}`,
    {method: 'GET', authenticated: false}
  );
  return response.authorization_url;
}

export async function getCurrentUser(): Promise<User> {
  return apiRequest<User>('/auth/me', {method: 'GET'});
}

export async function logout(): Promise<void> {
  // The backend revokes the refresh token and clears both cookies.
  await apiRequest('/auth/logout', {method: 'POST'});
}

export async function exportMyData(): Promise<unknown> {
  return apiRequest<unknown>('/auth/me/export', {method: 'GET'});
}

export async function deleteMyAccount(): Promise<void> {
  await apiRequest('/auth/me', {method: 'DELETE'});
}
