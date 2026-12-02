import { adminApiClient } from '../apiClient';

export const adminService = {
  async getWarga() {
    const response = await adminApiClient.get('/admin/warga');
    return response.data;
  },

  async createWarga(payload) {
    try {
      const response = await adminApiClient.post('/admin/warga', payload);
      return response.data;
    } catch (err) {
      if (err.status === 404 || err.status === 405) {
        try {
          const fallback = await adminApiClient.post('/api/admin/warga', payload);
          return fallback.data;
        } catch {}
      }
      throw err;
    }
  },

  async updateWarga(idUser, payload) {
    try {
      const response = await adminApiClient.put(`/admin/warga/${idUser}`, payload);
      return response.data;
    } catch (err) {
      if (err.status === 404 || err.status === 405) {
        try {
          const fallback = await adminApiClient.put(`/api/admin/warga/${idUser}`, payload);
          return fallback.data;
        } catch {}
      }
      throw err;
    }
  },

  async deactivateWarga(idUser, payload) {
    try {
      const response = await adminApiClient.put(`/admin/warga/${idUser}/deactivate`, payload);
      return response.data;
    } catch (error) {
      if (error.status !== 404 && error.status !== 405) throw error;
      const fallback = await adminApiClient.put(`/api/admin/warga/${idUser}/deactivate`, payload);
      return fallback.data;
    }
  },

  async activateWarga(idUser) {
    try {
      const response = await adminApiClient.put(`/admin/warga/${idUser}/activate`);
      return response.data;
    } catch (error) {
      if (error.status !== 404 && error.status !== 405) throw error;
      const fallback = await adminApiClient.put(`/api/admin/warga/${idUser}/activate`);
      return fallback.data;
    }
  },

  async getEligibleResidents() {
    const response = await adminApiClient.get('/admin/warga/eligible');
    return response.data;
  },

  async createEligibleResident(payload) {
    const response = await adminApiClient.post('/admin/warga/eligible', payload);
    return response.data;
  },

  async updateEligibleResident(idResident, payload) {
    const response = await adminApiClient.put(`/admin/warga/eligible/${idResident}`, payload);
    return response.data;
  },

  async deactivateEligibleResident(idResident) {
    const response = await adminApiClient.delete(`/admin/warga/eligible/${idResident}`);
    return response.data;
  },

  async getPengaduan(params = {}) {
    const response = await adminApiClient.get('/admin/pengaduan', { params });
    return response.data;
  },

  async getPengaduanRekapPdf(params = {}) {
    const response = await adminApiClient.get('/admin/pengaduan/rekap-pdf', {
      params,
      responseType: 'blob',
    });
    return response.data;
  },

  async updateStatus(idLaporan, payload) {
    const response = await adminApiClient.put(`/admin/pengaduan/${idLaporan}`, payload);
    return response.data;
  },

  async createPengaduan(payload) {
    const response = await adminApiClient.post('/admin/pengaduan', payload);
    return response.data;
  },

  async updatePengaduan(idLaporan, payload) {
    const response = await adminApiClient.put(`/admin/pengaduan/${idLaporan}`, payload);
    return response.data;
  },

  async deletePengaduan(idLaporan) {
    const response = await adminApiClient.delete(`/admin/pengaduan/${idLaporan}`);
    return response.data;
  },

  async analyzeHousePhoto(file) {
    const formData = new FormData();
    formData.append('file', file, file.name || 'bukti-rumah');
    const response = await adminApiClient.post('/admin/validate-house', formData, {
      timeout: 120000,
    });
    return response.data;
  },

  async getAuditLogs(params = {}) {
    const response = await adminApiClient.get('/admin/audit-logs', { params });
    return response.data;
  },

  async getAuditLogRekapPdf(params = {}) {
    const response = await adminApiClient.get('/admin/audit-logs/rekap-pdf', { params, responseType: 'blob' });
    return response.data;
  },

  async getPendingWarga() {
    const response = await adminApiClient.get('/admin/pending-warga');
    return response.data;
  },

  async approveWarga(idUser) {
    try {
      const response = await adminApiClient.put(`/admin/approve-warga/${idUser}`);
      return response.data;
    } catch (err) {
      if (err.status === 404 || err.status === 405) {
        try {
          const fallbackPost = await adminApiClient.post(`/admin/approve-warga/${idUser}`);
          return fallbackPost.data;
        } catch {
          const fallbackApi = await adminApiClient.put(`/api/admin/approve-warga/${idUser}`);
          return fallbackApi.data;
        }
      }
      throw err;
    }
  },

  async rejectWarga(idUser) {
    try {
      const response = await adminApiClient.put(`/admin/reject-warga/${idUser}`);
      return response.data;
    } catch (err) {
      if (err.status === 404 || err.status === 405) {
        try {
          const fallbackPost = await adminApiClient.post(`/admin/reject-warga/${idUser}`);
          return fallbackPost.data;
        } catch {
          const fallbackApi = await adminApiClient.put(`/api/admin/reject-warga/${idUser}`);
          return fallbackApi.data;
        }
      }
      throw err;
    }
  },

  async getPenerimaBansos(params = {}) {
    const response = await adminApiClient.get('/bansos/admin/penerima', { params });
    return response.data;
  },

  async createPenerimaBansos(payload) {
    const response = await adminApiClient.post('/bansos', payload);
    return response.data;
  },

  async updatePenerimaBansos(idBansos, payload) {
    const response = await adminApiClient.put(`/bansos/admin/penerima/${idBansos}`, payload);
    return response.data;
  },

  async archivePenerimaBansos(idBansos) {
    const response = await adminApiClient.delete(`/bansos/admin/penerima/${idBansos}`);
    return response.data;
  },

  async getWilayah() {
    const response = await adminApiClient.get('/wilayah/admin');
    return response.data;
  },

  async createWilayah(payload) {
    const response = await adminApiClient.post('/wilayah/admin', payload);
    return response.data;
  },

  async updateWilayah(idWilayah, payload) {
    const response = await adminApiClient.put(`/wilayah/admin/${idWilayah}`, payload);
    return response.data;
  },

  async archiveWilayah(idWilayah) {
    const response = await adminApiClient.delete(`/wilayah/admin/${idWilayah}`);
    return response.data;
  },

  async getSiteSettings() {
    const response = await adminApiClient.get('/settings/admin');
    return response.data;
  },

  async updateSiteSettings(payload) {
    const response = await adminApiClient.put('/settings/admin', payload);
    return response.data;
  },

  async updateStaffPortalPin(payload) {
    const response = await adminApiClient.put('/settings/admin/staff-pin', payload);
    return response.data;
  },

  async getBackups() {
    const response = await adminApiClient.get('/admin/backups');
    return response.data;
  },

  async createBackup() {
    const response = await adminApiClient.post('/admin/backups');
    return response.data;
  },

  async downloadBackup(filename) {
    const response = await adminApiClient.get(`/admin/backups/${encodeURIComponent(filename)}`, {
      responseType: 'blob',
    });
    return response;
  },

  async restoreBackup({ backup_file, current_password, confirmation }) {
    const formData = new FormData();
    formData.append('backup_file', backup_file);
    formData.append('current_password', current_password);
    formData.append('confirmation', confirmation);
    const response = await adminApiClient.post('/admin/backups/restore', formData);
    return response.data;
  },

  async restoreServerBackup(filename, { current_password, confirmation }) {
    const formData = new FormData();
    formData.append('current_password', current_password);
    formData.append('confirmation', confirmation);
    const response = await adminApiClient.post(
      `/admin/backups/${encodeURIComponent(filename)}/restore`,
      formData,
    );
    return response.data;
  },

  async getAdminSecurity() {
    const response = await adminApiClient.get('/auth/admin/security');
    return response.data;
  },

  async updateAdminLoginAlert(enabled) {
    const response = await adminApiClient.patch('/auth/admin/security/login-alert', { enabled });
    return response.data;
  },

  async changeAdminPassword(payload) {
    const response = await adminApiClient.post('/auth/admin/security/password', payload);
    return response.data;
  },

  async revokeAdminSessions() {
    const response = await adminApiClient.post('/auth/admin/security/revoke-sessions');
    return response.data;
  },

  async getNotifications() {
    const response = await adminApiClient.get('/notifications');
    return response.data;
  },

  async markAsRead(idNotification) {
    const response = await adminApiClient.patch(`/notifications/${idNotification}/read`);
    return response.data;
  },

  async markAllAsRead() {
    const response = await adminApiClient.patch('/notifications/read-all');
    return response.data;
  },

  async dismissNotification(idNotification) {
    const response = await adminApiClient.delete(`/notifications/${idNotification}/dismiss`);
    return response.data;
  },

  async dismissReadNotifications() {
    const response = await adminApiClient.delete('/notifications/dismiss-read');
    return response.data;
  },

  async dismissAllNotifications() {
    const response = await adminApiClient.delete('/notifications/dismiss-all');
    return response.data;
  },

  async getJadwal() {
    try {
      const response = await adminApiClient.get('/jadwal');
      return response.data;
    } catch (err) {
      if (err.status === 404) {
        try {
          const fallbackAdmin = await adminApiClient.get('/admin/jadwal');
          return fallbackAdmin.data;
        } catch {
          const fallbackApi = await adminApiClient.get('/api/jadwal');
          return fallbackApi.data;
        }
      }
      throw err;
    }
  },

  async createJadwal(payload) {
    try {
      const response = await adminApiClient.post('/admin/jadwal', payload);
      return response.data;
    } catch (err) {
      if (err.status === 404 || err.status === 405) {
        try {
          const fallbackJadwal = await adminApiClient.post('/jadwal', payload);
          return fallbackJadwal.data;
        } catch {
          const fallbackApi = await adminApiClient.post('/api/admin/jadwal', payload);
          return fallbackApi.data;
        }
      }
      throw err;
    }
  },

  async updateJadwal(idJadwal, payload) {
    const response = await adminApiClient.put(`/admin/jadwal/${idJadwal}`, payload);
    return response.data;
  },

  async archiveJadwal(idJadwal) {
    const response = await adminApiClient.delete(`/admin/jadwal/${idJadwal}`);
    return response.data;
  },

  async sendNotification(payload) {
    const paths = ['/notifications/fcm/send', '/api/notifications/fcm/send', '/notifications/send'];
    let lastError;
    for (const path of paths) {
      try {
        const response = await adminApiClient.post(path, payload);
        return response.data;
      } catch (err) {
        lastError = err;
        if (err.status !== 404 && err.status !== 405) throw err;
      }
    }
    throw lastError;
  },

  async sendNotificationToToken(payload) {
    const paths = ['/notifications/fcm/send-to-token', '/api/notifications/fcm/send-to-token'];
    let lastError;
    for (const path of paths) {
      try {
        const response = await adminApiClient.post(path, payload);
        return response.data;
      } catch (err) {
        lastError = err;
        if (err.status !== 404 && err.status !== 405) throw err;
      }
    }
    throw lastError;
  },

  async getNotifications() {
    const response = await adminApiClient.get('/notifications/admin');
    return response.data;
  },

  async updateNotification(idNotification, payload) {
    const response = await adminApiClient.put(`/notifications/${idNotification}`, payload);
    return response.data;
  },

  async deleteNotification(idNotification) {
    const response = await adminApiClient.delete(`/notifications/${idNotification}`);
    return response.data;
  },

  async archiveNotification(idNotification) {
    const response = await adminApiClient.patch(`/notifications/${idNotification}/archive`);
    return response.data;
  },
};
