import { api } from '@/lib/api-client';

export interface ManagedUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  roles: Array<'admin' | 'author'>;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export async function fetchUsers() {
  const { data } = await api.get<ManagedUser[]>('/users');
  return data;
}

export async function createUser(payload: { fullName: string; email: string; password: string; roles: Array<'admin' | 'author'>; isActive?: boolean }) {
  const { data } = await api.post<ManagedUser>('/users', payload);
  return data;
}

export async function updateUser(id: string, payload: Partial<{ fullName: string; password: string; roles: Array<'admin' | 'author'>; isActive: boolean }>) {
  const { data } = await api.patch<ManagedUser>(`/users/${id}`, payload);
  return data;
}
