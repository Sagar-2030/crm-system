import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import api from './api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [organizations, setOrganizations] = useState([]);
  const [activeOrganization, setActiveOrganization] = useState(null);
  const [loading, setLoading] = useState(true);

  const acceptSession = useCallback((data) => {
    setUser(data.user || null);
    setOrganizations(data.organizations || []);
    setActiveOrganization(data.activeOrganization || null);
  }, []);

  useEffect(() => {
    localStorage.removeItem('crm_token');
    api.get('/auth/me')
      .then((res) => acceptSession(res.data))
      .catch(() => { setUser(null); setOrganizations([]); setActiveOrganization(null); })
      .finally(() => setLoading(false));
  }, [acceptSession]);

  const login = useCallback(async (identifier, password) => {
    const res = await api.post('/auth/login', { identifier, password });
    acceptSession(res.data);
  }, [acceptSession]);

  const requestPasswordReset = useCallback(async (email) => {
    const res = await api.post('/auth/forgot-password', { email });
    return res.data;
  }, []);

  const resetPassword = useCallback(async (token, password) => {
    const res = await api.post('/auth/reset-password', { token, password });
    return res.data;
  }, []);

  const signup = useCallback(async (name, email, password, invitationToken) => {
    const res = await api.post('/auth/signup', { name, email, password, invitationToken });
    acceptSession(res.data);
  }, [acceptSession]);

  const bootstrap = useCallback(async (payload) => {
    const res = await api.post('/auth/bootstrap', payload);
    acceptSession(res.data);
  }, [acceptSession]);

  const switchOrganization = useCallback(async (organizationId) => {
    const res = await api.post('/organizations/switch', { organizationId });
    setActiveOrganization(res.data.organization);
    window.location.assign('/');
  }, []);

  const refreshOrganizations = useCallback(async () => {
    const res = await api.get('/auth/me');
    acceptSession(res.data);
  }, [acceptSession]);

  const logout = useCallback(() => {
    api.post('/auth/logout').catch(() => {});
    localStorage.removeItem('crm_token');
    setUser(null);
    setOrganizations([]);
    setActiveOrganization(null);
  }, []);

  const updateUser = useCallback((updatedUser) => setUser(updatedUser), []);
  const organizationRole = user?.organizationRole;
  const isManager = ['owner', 'admin', 'sales_manager'].includes(organizationRole) || (!organizationRole && ['superadmin', 'manager'].includes(user?.role));
  const canManageWorkspace = ['owner', 'admin'].includes(organizationRole) || (!organizationRole && ['superadmin', 'manager'].includes(user?.role));
  const canWrite = Boolean(user && (organizationRole ? organizationRole !== 'viewer' : user.role !== 'viewer'));

  return <AuthContext.Provider value={{
    user, loading, organizations, activeOrganization, organizationRole, canManageWorkspace, canWrite,
    login, requestPasswordReset, resetPassword, signup, bootstrap, switchOrganization, refreshOrganizations, logout, updateUser, isManager,
  }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
