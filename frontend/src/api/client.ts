import axios from 'axios';
import { ElMessage } from 'element-plus';

export const api = axios.create({
  baseURL: '',
  timeout: 30000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('drg_token');
  if (token) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (resp) => {
    if (resp.config.responseType === 'blob') return resp;
    const body = resp.data;
    if (body && typeof body.code === 'number' && body.code !== 200) {
      ElMessage.error(body.msg || '操作失败');
      return Promise.reject(new Error(body.msg || 'API Error'));
    }
    return resp;
  },
  (err) => {
    const status = err?.response?.status;
    const msg = err?.response?.data?.msg || err.message || '网络请求异常';
    if (status === 401) {
      localStorage.removeItem('drg_token');
      if (!window.location.pathname.startsWith('/login')) {
        window.location.href = '/login';
      }
    } else {
      ElMessage.error(msg);
    }
    return Promise.reject(err);
  }
);

export async function downloadFile(url: string, filename: string, method: 'get' | 'post' = 'get', body?: any) {
  const resp =
    method === 'post'
      ? await api.post(url, body, { responseType: 'blob' })
      : await api.get(url, { responseType: 'blob' });
  const blob = new Blob([resp.data]);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

export async function fetchBlobUrl(url: string): Promise<string> {
  const resp = await api.get(url, { responseType: 'blob' });
  return URL.createObjectURL(new Blob([resp.data], { type: String(resp.headers['content-type'] || 'application/pdf') }));
}
