import { defineStore } from 'pinia';
import { api } from '../api/client';

export interface MenuItem {
  id: string;
  parent_id: string | null;
  code: string;
  name: string;
  path: string;
  icon: string;
  menu_type: string;
  perm_code: string;
  module_key: string;
  sort_order: number;
}

export interface UserProfile {
  userId: string;
  username: string;
  realName: string;
  roleId: string;
  roleCode: string;
  roleName?: string;
  deptCode: string | null;
  doctorCode: string | null;
}

export const useAuthStore = defineStore('auth', {
  state: () => ({
    token: localStorage.getItem('drg_token') || '',
    user: JSON.parse(localStorage.getItem('drg_user') || 'null') as UserProfile | null,
    menus: JSON.parse(localStorage.getItem('drg_menus') || '[]') as MenuItem[],
    orgData: null as { campuses: any[]; depts: any[]; medGroups: any[]; doctors: any[] } | null,
  }),
  actions: {
    async login(username: string, password: string) {
      const resp = await api.post('/api/auth/login', { username, password });
      const { token, user, menus } = resp.data.data;
      this.token = token;
      this.user = user;
      this.menus = menus;
      localStorage.setItem('drg_token', token);
      localStorage.setItem('drg_user', JSON.stringify(user));
      localStorage.setItem('drg_menus', JSON.stringify(menus));
      await this.loadOrgData();
    },
    async fetchMe() {
      if (!this.token) return;
      const resp = await api.get('/api/auth/me');
      const { user, role, menus } = resp.data.data;
      this.user = {
        userId: user.id,
        username: user.username,
        realName: user.real_name,
        roleId: user.role_id,
        roleCode: user.role_code,
        roleName: role?.name || user.role_code,
        deptCode: user.dept_code,
        doctorCode: user.doctor_code,
      };
      this.menus = menus;
      localStorage.setItem('drg_user', JSON.stringify(this.user));
      localStorage.setItem('drg_menus', JSON.stringify(menus));
      if (!this.orgData) await this.loadOrgData();
    },
    async loadOrgData() {
      try {
        const resp = await api.get('/api/dict/org');
        this.orgData = resp.data.data;
      } catch {
        // Ignore
      }
    },
    logout() {
      this.token = '';
      this.user = null;
      this.menus = [];
      this.orgData = null;
      localStorage.removeItem('drg_token');
      localStorage.removeItem('drg_user');
      localStorage.removeItem('drg_menus');
    },
  },
});
