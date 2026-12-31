import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity, AlertCircle, ArrowDownLeft, ArrowLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, Bell,
  BadgeCheck, Check, CheckCircle2, ChevronDown, ChevronRight, Copy, Eye, EyeOff,
  FileText, Home, Info, Landmark, LockKeyhole, LogOut, Mail, Menu, Plus, Search,
  Send, Settings, ShieldCheck, UserRound, Wallet, X
} from 'lucide-react';
import './style.css';

const TOKEN_KEY = 'cashora_token';
const USER_KEY = 'cashora_user';
const API_PREFIX = `${import.meta.env.VITE_API_BASE_URL || ''}/api`;

async function apiRequest(path, { method = 'GET', body, token } = {}) {
  let response;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 30000);
  try {
    response = await fetch(`${API_PREFIX}${path}`, {
      method,
      credentials: 'same-origin',
      signal: controller.signal,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    });
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('The request timed out after 30 seconds. Check MongoDB and the backend logs.');
    throw new Error('Could not reach the banking API. Check that the backend is running and the /api proxy is configured.');
  } finally {
    window.clearTimeout(timeout);
  }

  const raw = await response.text();
  let data = {};
  if (raw) {
    try { data = JSON.parse(raw); }
    catch { data = { message: raw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220) }; }
  }
  if (!response.ok) {
    const message = data.message || data.error || `Request failed (${response.status})`;
    throw new Error(message);
  }
  return data;
}

function readStoredUser() {
  try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); }
  catch { return null; }
}

function formatMoney(value, currency = 'INR') {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2
  }).format(Number(value) || 0);
}

function shortId(value = '') {
  if (!value) return '—';
  return `${String(value).slice(0, 6)}…${String(value).slice(-4)}`;
}

function App() {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) || '');
  const [user, setUser] = useState(readStoredUser);
  const [page, setPage] = useState(() => localStorage.getItem(TOKEN_KEY) ? 'Overview' : 'Login');
  const [accounts, setAccounts] = useState([]);
  const [balances, setBalances] = useState({});
  const [notice, setNotice] = useState('');
  const [noticeType, setNoticeType] = useState('success');
  const [busy, setBusy] = useState(false);
  const [hideBalances, setHideBalances] = useState(() => localStorage.getItem('cashora_hide_balances') === 'true');
  const [lastTransaction, setLastTransaction] = useState(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const flash = useCallback((message, type = 'success') => {
    setNotice(message);
    setNoticeType(type);
    window.clearTimeout(flash.timer);
    flash.timer = window.setTimeout(() => setNotice(''), 5500);
  }, []);

  const clearSession = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    setToken('');
    setUser(null);
    setAccounts([]);
    setBalances({});
    setPage('Login');
  }, []);

  const loadAccounts = useCallback(async (activeToken = token) => {
    if (!activeToken) return;
    const data = await apiRequest('/accounts/', { token: activeToken });
    const list = Array.isArray(data.accounts) ? data.accounts : [];
    setAccounts(list);
    const balancePairs = await Promise.all(list.map(async (account) => {
      try {
        const result = await apiRequest(`/accounts/balance/${account._id}`, { token: activeToken });
        return [account._id, Number(result.balance) || 0];
      } catch (error) {
        if (/unauthorized|token/i.test(error.message)) throw error;
        return [account._id, 0];
      }
    }));
    setBalances(Object.fromEntries(balancePairs));
    return list;
  }, [token]);

  useEffect(() => {
    if (!token) return;
    loadAccounts(token).catch((error) => {
      if (/unauthorized|token is invalid|token is missing/i.test(error.message)) {
        clearSession();
        flash('Your session expired. Please sign in again.', 'error');
      } else {
        flash(error.message, 'error');
      }
    });
  }, [token, loadAccounts, clearSession, flash]);

  const handleAuthSuccess = (data) => {
    if (!data?.token || !data?.user) {
      flash('The API response did not include a user session. Check the backend response.', 'error');
      return;
    }
    localStorage.setItem(TOKEN_KEY, data.token);
    localStorage.setItem(USER_KEY, JSON.stringify(data.user));
    setToken(data.token);
    setUser(data.user);
    setPage('Overview');
    flash('Your Cashora account is ready. Welcome in.');
  };

  const logout = async () => {
    try { await apiRequest('/auth/logout', { method: 'POST', token }); }
    catch { /* Clear the local session even if the backend is unavailable. */ }
    clearSession();
    flash('You have been signed out.');
  };

  const createAccount = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await apiRequest('/accounts/', { method: 'POST', token });
      await loadAccounts(token);
      if (result.welcomeTransfer?.credited) {
        flash(`Your first account received ${formatMoney(result.welcomeTransfer.amount)} from Cashora Demo Treasury.`);
      } else {
        flash('Your new account has been created. The welcome transfer is issued only once per customer.');
      }
      setPage('My Accounts');
    } catch (error) {
      flash(error.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const totalBalance = useMemo(
    () => Object.values(balances).reduce((sum, amount) => sum + (Number(amount) || 0), 0),
    [balances]
  );

  const onTransferComplete = async (transaction) => {
    setLastTransaction(transaction);
    await loadAccounts(token);
    setPage('Transaction Details');
    flash('Transfer completed successfully.');
  };

  if (!token) {
    return (
      <div className="auth-app">
        <AuthPage onSuccess={handleAuthSuccess} flash={flash} />
        {notice && <Toast message={notice} type={noticeType} onClose={() => setNotice('')} />}
      </div>
    );
  }

  return (
    <div className="workspace-app">
      <Sidebar page={page} setPage={setPage} logout={logout} open={mobileNavOpen} close={() => setMobileNavOpen(false)} />
      <div className="workspace-main">
        <Topbar page={page} user={user} setPage={setPage} onMenu={() => setMobileNavOpen((v) => !v)} />
        <main className="page-content">
          {page === 'Overview' && (
            <OverviewPage
              user={user} accounts={accounts} balances={balances} total={totalBalance} token={token}
              hidden={hideBalances} toggleHidden={() => setHideBalances((v) => !v)}
              money={formatMoney} setPage={setPage} createAccount={createAccount} busy={busy}
            />
          )}
          {page === 'My Accounts' && (
            <AccountsPage accounts={accounts} balances={balances} money={formatMoney}
              createAccount={createAccount} busy={busy} hidden={hideBalances} />
          )}
          {page === 'Transactions' && <TransactionsPage setPage={setPage} token={token} money={formatMoney} onSelect={(transaction) => { setLastTransaction(transaction); setPage('Transaction Details'); }} />}
          {page === 'Transfer Money' && (
            <TransferPage accounts={accounts} balances={balances} token={token} money={formatMoney}
              busy={busy} setBusy={setBusy} onComplete={onTransferComplete} flash={flash} />
          )}
          {page === 'Transaction Details' && (
            <TransactionDetailsPage transaction={lastTransaction} setPage={setPage} money={formatMoney} />
          )}
          {page === 'Profile' && <ProfilePage user={user} accounts={accounts} setPage={setPage} />}
          {page === 'Settings' && (
            <SettingsPage hidden={hideBalances} setHidden={setHideBalances} logout={logout} flash={flash} />
          )}
        </main>
      </div>
      {notice && <Toast message={notice} type={noticeType} onClose={() => setNotice('')} />}
    </div>
  );
}

function Brand({ compact = false }) {
  return (
    <div className={`brand ${compact ? 'brand-compact' : ''}`}>
      <span className="brand-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19V5l14 14V5" /></svg></span>
      <span>Cashora</span>
    </div>
  );
}

function AuthPage({ onSuccess, flash }) {
  const [mode, setMode] = useState('register');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [terms, setTerms] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [forgotOpen, setForgotOpen] = useState(false);

  const strength = useMemo(() => {
    if (!password) return 0;
    let score = 0;
    if (password.length >= 8) score++;
    if (/[A-Z]/.test(password)) score++;
    if (/[0-9]/.test(password)) score++;
    if (/[^A-Za-z0-9]/.test(password)) score++;
    return score;
  }, [password]);

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setError('');
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = name.trim();
    if (!/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(cleanEmail)) {
      setError('Enter a valid email address.'); return;
    }
    if (mode === 'register') {
      if (cleanName.length < 2 || cleanName.length > 50) {
        setError('Enter a name between 2 and 50 characters.'); return;
      }
      if (password.length < 8) { setError('Password must be at least 8 characters.'); return; }
      if (password !== confirmPassword) { setError('Your passwords do not match.'); return; }
      if (!terms) { setError('Please accept the terms and conditions to continue.'); return; }
    } else if (password.length < 8) {
      setError('Password must be at least 8 characters.'); return;
    }

    setBusy(true);
    try {
      const data = await apiRequest(`/auth/${mode}`, {
        method: 'POST',
        body: mode === 'register'
          ? { name: cleanName, email: cleanEmail, password }
          : { email: cleanEmail, password }
      });
      onSuccess(data);
    } catch (err) {
      setError(err.message || 'Unable to complete your request.');
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (next) => {
    setMode(next); setError(''); setForgotOpen(false);
    if (next === 'login') { setConfirmPassword(''); setTerms(false); }
  };

  return (
    <div className="auth-layout">
      <aside className="auth-showcase">
        <Brand />
        <div className="showcase-center">
          <div className="showcase-copy">
            <h2>Your money,<br />clearly in view.</h2>
            <p>Accounts, transfers and history in one calm place.</p>
          </div>
          <div className="showcase-balance">
            <div className="showcase-balance-top"><span>Total balance</span><span className="sample-pill">Sample</span></div>
            <strong>₹3,75,971.25</strong>
            <span className="green-rule" />
            <div className="showcase-security"><ShieldCheck size={18} /><span>Every transfer is confirmed before it is sent.</span></div>
          </div>
        </div>
        <div className="showcase-footer">Personal banking, made simple.</div>
      </aside>

      <main className="auth-form-panel">
        <div className="auth-form">
          <div className="auth-heading">
            <h1>{mode === 'register' ? 'Create your account' : 'Welcome back'}</h1>
            <p>{mode === 'register' ? 'It takes about a minute.' : 'Sign in to your Cashora account.'}</p>
          </div>

          {forgotOpen ? (
            <div className="unsupported-note">
              <div className="unsupported-icon"><Info size={19} /></div>
              <div><strong>Password recovery is not available yet.</strong><p>The supplied backend does not expose a password-reset endpoint. Please sign in with your existing password.</p></div>
              <button className="text-action" onClick={() => setForgotOpen(false)}>Back to sign in</button>
            </div>
          ) : (
            <form className="auth-fields" onSubmit={submit} noValidate>
              {mode === 'register' && (
                <Field label="Full name" icon={<UserRound size={18} />}>
                  <input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="As on your ID" maxLength={50} required />
                </Field>
              )}
              <Field label="Email address" icon={<Mail size={18} />}>
                <input type="email" autoComplete="email" value={email} onChange={(e) => { setEmail(e.target.value); if (error) setError(''); }} placeholder="you@example.com" required />
              </Field>
              <Field label="Password" icon={<LockKeyhole size={18} />}>
                <input type={showPassword ? 'text' : 'password'} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" minLength={8} required />
                <button className="input-icon-button" type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((v) => !v)}>{showPassword ? <EyeOff size={19} /> : <Eye size={19} />}</button>
              </Field>
              {mode === 'register' && (
                <div className="password-strength">
                  <div className="strength-bars">{[1, 2, 3, 4].map((n) => <span key={n} className={strength >= n ? `strength-${strength}` : ''} />)}</div>
                  <span>{password ? ['Too short', 'Fair', 'Good', 'Strong', 'Very strong'][strength] : 'Strength: enter a password'}</span>
                </div>
              )}
              {mode === 'register' && (
                <Field label="Confirm password" icon={<LockKeyhole size={18} />}>
                  <input type={showConfirm ? 'text' : 'password'} autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Enter your password again" minLength={8} required />
                  <button className="input-icon-button" type="button" aria-label={showConfirm ? 'Hide confirmation password' : 'Show confirmation password'} onClick={() => setShowConfirm((v) => !v)}>{showConfirm ? <EyeOff size={19} /> : <Eye size={19} />}</button>
                </Field>
              )}
              {mode === 'register' ? (
                <label className="check-row"><input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} /><span>I agree to the terms and conditions</span></label>
              ) : (
                <div className="auth-options">
                  <label className="check-row"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /><span>Remember me</span></label>
                  <button className="link-button" type="button" onClick={() => setForgotOpen(true)}>Forgot password?</button>
                </div>
              )}
              {error && <div className="form-error" role="alert"><AlertCircle size={16} /><span>{error}</span></div>}
              <button className="btn btn-primary auth-submit" type="submit" disabled={busy}>
                {busy ? <><span className="spinner" /> {mode === 'register' ? 'Creating account…' : 'Signing in…'}</> : <>{mode === 'register' ? 'Create account' : 'Sign in'} <ArrowUpRight size={18} /></>}
              </button>
              <div className="auth-switch">
                <span>{mode === 'register' ? 'Already have an account?' : 'New to Cashora?'}</span>
                <button type="button" onClick={() => switchMode(mode === 'register' ? 'login' : 'register')}>{mode === 'register' ? 'Sign in' : 'Create an account'}</button>
              </div>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}

function Field({ label, icon, children }) {
  return (
    <label className="form-field">
      <span className="field-label">{label}</span>
      <span className="input-wrap"><span className="field-icon">{icon}</span>{children}</span>
    </label>
  );
}

const NAV_ITEMS = [
  { name: 'Overview', icon: Home },
  { name: 'My Accounts', icon: Wallet },
  { name: 'Transactions', icon: Activity },
  { name: 'Transfer Money', icon: ArrowLeftRight },
  { name: 'Profile', icon: UserRound },
  { name: 'Settings', icon: Settings }
];

function Sidebar({ page, setPage, logout, open, close }) {
  return (
    <>
      {open && <button className="mobile-scrim" aria-label="Close menu" onClick={close} />}
      <aside className={`sidebar ${open ? 'sidebar-open' : ''}`}>
        <div className="sidebar-brand"><Brand /><button className="sidebar-close" aria-label="Close menu" onClick={close}><X size={20} /></button></div>
        <div className="sidebar-label">WORKSPACE</div>
        <nav className="side-nav">
          {NAV_ITEMS.map(({ name, icon: Icon }) => (
            <button key={name} className={`nav-item ${page === name ? 'nav-active' : ''}`} onClick={() => { setPage(name); close(); }}>
              <Icon size={19} strokeWidth={1.8} /><span>{name}</span>{page === name && <span className="nav-current-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-safety"><ShieldCheck size={20} /><span>Never share your password or one-time codes with anyone.</span></div>
          <button className="nav-item logout-item" onClick={logout}><LogOut size={19} /><span>Logout</span></button>
        </div>
      </aside>
    </>
  );
}

function Topbar({ page, user, setPage, onMenu }) {
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const initials = (user?.name || 'User').split(/\s+/).filter(Boolean).slice(0, 2).map((v) => v[0]).join('').toUpperCase();
  return (
    <header className="topbar">
      <button className="mobile-menu-button" aria-label="Open navigation" onClick={onMenu}><Menu size={21} /></button>
      <div className="breadcrumb"><span>Workspace</span><span className="breadcrumb-slash">/</span><strong>{page}</strong></div>
      <div className="topbar-actions">
        <button className="topbar-icon" aria-label="Search transactions" onClick={() => setPage('Transactions')}><Search size={19} /></button>
        <div className="topbar-popover-wrap">
          <button className={`topbar-icon ${notificationsOpen ? 'topbar-icon-open' : ''}`} aria-label="Notifications" onClick={() => { setNotificationsOpen((v) => !v); setMenuOpen(false); }}><Bell size={19} /><i className="notification-dot" /></button>
          {notificationsOpen && <div className="popover notification-popover"><strong>Notifications</strong><div className="notification-empty"><Bell size={18} /><span>You’re all caught up. New account activity will appear here.</span></div></div>}
        </div>
        <div className="topbar-popover-wrap">
          <button className="profile-trigger" onClick={() => { setMenuOpen((v) => !v); setNotificationsOpen(false); }}>
            <span className="avatar">{initials || 'U'}</span><span className="profile-trigger-name">{user?.name || 'Account'}</span><ChevronDown size={15} />
          </button>
          {menuOpen && <div className="popover account-popover"><button onClick={() => { setPage('Profile'); setMenuOpen(false); }}><UserRound size={17} /> Profile</button><button onClick={() => { setPage('Settings'); setMenuOpen(false); }}><Settings size={17} /> Settings</button></div>}
        </div>
      </div>
    </header>
  );
}

function PageHeading({ eyebrow, title, subtitle, actions }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{subtitle}</p></div>{actions && <div className="heading-actions">{actions}</div>}</div>;
}

function OverviewPage({ user, accounts, balances, total, token, hidden, toggleHidden, money, setPage, createAccount, busy }) {
  const [recentTransactions, setRecentTransactions] = useState([]);
  useEffect(() => {
    let active = true;
    apiRequest('/transactions/', { token })
      .then((data) => { if (active) setRecentTransactions((data.transactions || []).slice(0, 4)); })
      .catch(() => { if (active) setRecentTransactions([]); });
    return () => { active = false; };
  }, [token]);
  const firstName = (user?.name || '').trim().split(/\s+/)[0] || 'there';
  return (
    <div className="page-stack">
      <div className="welcome-row"><div><div className="eyebrow">YOUR FINANCIAL OVERVIEW</div><h1>Good morning, {firstName}</h1><p>Here's your financial overview.</p></div><div className="date-chip"><span className="online-dot" /> All systems operational</div></div>
      <section className="overview-balance-card">
        <div className="balance-card-top"><span>Total available balance</span><button className="balance-visibility" onClick={toggleHidden} aria-label={hidden ? 'Show balances' : 'Hide balances'}>{hidden ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
        <div className="overview-total">{hidden ? '₹ ••••••' : money(total)}</div>
        <div className="balance-card-foot"><span>Across {accounts.length} {accounts.length === 1 ? 'account' : 'accounts'}</span><span>Balances calculated from your account ledger</span></div>
        <span className="balance-decoration balance-decoration-one" /><span className="balance-decoration balance-decoration-two" />
      </section>
      <div className="quick-actions-grid">
        <button className="quick-action" onClick={() => setPage('Transfer Money')}><span className="quick-action-icon quick-action-green"><Send size={20} /></span><strong>Send money</strong><small>Make a secure transfer</small><ArrowUpRight className="quick-arrow" size={17} /></button>
        <button className="quick-action" onClick={() => setPage('My Accounts')}><span className="quick-action-icon"><Wallet size={20} /></span><strong>My accounts</strong><small>View your accounts</small><ArrowUpRight className="quick-arrow" size={17} /></button>
        <button className="quick-action" onClick={createAccount} disabled={busy}><span className="quick-action-icon"><Plus size={20} /></span><strong>Open account</strong><small>Create another account</small><ArrowUpRight className="quick-arrow" size={17} /></button>
      </div>
      <div className="section-heading-row"><div><h2>Your accounts</h2><p>All your active Cashora accounts.</p></div><button className="inline-link" onClick={() => setPage('My Accounts')}>View all accounts <ChevronRight size={16} /></button></div>
      {accounts.length ? (
        <div className="account-card-grid">{accounts.slice(0, 3).map((account, index) => <AccountCard key={account._id} account={account} balance={balances[account._id]} index={index} money={money} hidden={hidden} />)}</div>
      ) : (
        <div className="empty-panel account-empty"><span className="empty-icon"><Wallet size={23} /></span><strong>No accounts yet</strong><p>Create your first account to start using Cashora.</p><button className="btn btn-primary" onClick={createAccount} disabled={busy}><Plus size={17} /> Open an account</button></div>
      )}
      <div className="overview-lower-grid">
        <section className="surface-card recent-card"><div className="section-heading-row"><div><h2>Recent transactions</h2><p>Your latest account activity.</p></div><button className="inline-link" onClick={() => setPage('Transactions')}>View all transactions <ChevronRight size={16} /></button></div>{recentTransactions.length ? <div className="recent-transaction-list">{recentTransactions.map((transaction) => { const isCredit = transaction.direction === 'CREDIT'; return <button className="recent-transaction-row" key={transaction._id} onClick={() => setPage('Transactions')}><span className={`recent-transaction-icon ${isCredit ? 'recent-credit' : 'recent-debit'}`}>{isCredit ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}</span><span className="recent-transaction-copy"><strong>{transaction.description || 'Money transfer'}</strong><small>{transaction.createdAt ? new Date(transaction.createdAt).toLocaleDateString('en-IN') : 'Recent activity'}</small></span><strong className={isCredit ? 'amount-credit' : 'amount-debit'}>{isCredit ? '+' : '−'}{money(transaction.amount)}</strong></button>; })}</div> : <div className="empty-transactions"><span className="empty-icon"><FileText size={21} /></span><strong>No transactions to show</strong><p>Your welcome credit and completed transfers will appear here.</p></div>}</section>
        <aside className="overview-tip"><div className="tip-icon"><ShieldCheck size={20} /></div><div className="eyebrow">A HELPFUL REMINDER</div><h3>Banking that feels<br />a little more human.</h3><p>Always double-check recipient account IDs before confirming a transfer.</p><span className="tip-accent" /></aside>
      </div>
    </div>
  );
}

function AccountCard({ account, balance, index = 0, money, hidden = false }) {
  const [copied, setCopied] = useState(false);
  const copyId = async () => {
    try { await navigator.clipboard.writeText(account._id); setCopied(true); window.setTimeout(() => setCopied(false), 1800); }
    catch { setCopied(false); }
  };
  return (
    <article className={`account-card account-card-${index % 3}`}>
      <div className="account-card-top"><span className="account-card-icon"><Landmark size={20} /></span><span className="status-pill"><i />{account.status || 'ACTIVE'}</span></div>
      <span className="account-label">AVAILABLE BALANCE</span>
      <strong className="account-balance">{hidden ? '₹ ••••••' : money(balance, account.currency || 'INR')}</strong>
      <div className="account-card-divider" />
      <div className="account-card-bottom"><div><small>ACCOUNT ID</small><strong title={account._id}>{shortId(account._id)}</strong></div><button className="copy-button" aria-label="Copy account ID" title="Copy account ID" onClick={copyId}>{copied ? <Check size={16} /> : <Copy size={16} />}</button></div>
    </article>
  );
}

function AccountsPage({ accounts, balances, money, createAccount, busy, hidden }) {
  return (
    <div className="page-stack">
      <PageHeading eyebrow="YOUR MONEY, ORGANIZED" title="My Accounts" subtitle={`${accounts.length} ${accounts.length === 1 ? 'account' : 'accounts'} linked to your profile.`} actions={<button className="btn btn-primary" onClick={createAccount} disabled={busy}><Plus size={17} /> Open account</button>} />
      {accounts.length ? (
        <div className="account-page-grid">{accounts.map((account, index) => <AccountCard key={account._id} account={account} balance={balances[account._id]} index={index} money={money} hidden={hidden} />)}</div>
      ) : (
        <div className="surface-card large-empty"><span className="empty-icon"><Wallet size={24} /></span><h2>No accounts yet</h2><p>Open your first account. Your account balance is calculated from the ledger on the server.</p><button className="btn btn-primary" onClick={createAccount} disabled={busy}><Plus size={17} /> Open your first account</button></div>
      )}
      <div className="info-banner"><ShieldCheck size={19} /><span><strong>Protected by design.</strong> Your balances are calculated from account ledger entries on the server.</span></div>
    </div>
  );
}

function TransactionsPage({ setPage, token, money, onSelect }) {
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('All time');
  const [typeFilter, setTypeFilter] = useState('All types');
  const [statusFilter, setStatusFilter] = useState('All statuses');
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest('/transactions/', { token })
      .then((data) => { if (active) setTransactions(Array.isArray(data.transactions) ? data.transactions : []); })
      .catch((err) => { if (active) setError(err.message || 'Unable to load transaction history.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token]);

  const now = Date.now();
  const filtered = transactions.filter((transaction) => {
    const transactionDate = new Date(transaction.createdAt || 0).getTime();
    const query = search.trim().toLowerCase();
    const matchesSearch = !query
      || String(transaction._id || '').toLowerCase().includes(query)
      || String(transaction.idempotencyKey || '').toLowerCase().includes(query)
      || String(transaction.description || '').toLowerCase().includes(query);
    const matchesDate = dateFilter === 'All time'
      || (dateFilter === 'Last 7 days' && transactionDate >= now - 7 * 24 * 60 * 60 * 1000)
      || (dateFilter === 'Last 30 days' && transactionDate >= now - 30 * 24 * 60 * 60 * 1000);
    const matchesType = typeFilter === 'All types' || transaction.direction === typeFilter.toUpperCase();
    const matchesStatus = statusFilter === 'All statuses' || transaction.status?.toLowerCase() === statusFilter.toLowerCase();
    return matchesSearch && matchesDate && matchesType && matchesStatus;
  });

  const clearFilters = () => {
    setSearch('');
    setDateFilter('All time');
    setTypeFilter('All types');
    setStatusFilter('All statuses');
  };

  return (
    <div className="page-stack">
      <PageHeading eyebrow="YOUR ACTIVITY" title="Transactions" subtitle="Review transfers and keep track of money moving in and out." actions={<button className="btn btn-primary" onClick={() => setPage('Transfer Money')}><ArrowUpRight size={17} /> Transfer money</button>} />
      <section className="surface-card transactions-card">
        <div className="transaction-toolbar">
          <div className="transaction-count"><strong>Transaction history</strong><span>{loading ? 'Loading your latest activity…' : `${filtered.length} transaction${filtered.length === 1 ? '' : 's'} shown · up to 100 most recent`}</span></div>
          <div className="transaction-filters">
            <label className="search-field"><Search size={17} /><input placeholder="Search transaction ID" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
            <select value={dateFilter} onChange={(e) => setDateFilter(e.target.value)}><option>All time</option><option>Last 7 days</option><option>Last 30 days</option></select>
            <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}><option>All types</option><option>Credit</option><option>Debit</option></select>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option>All statuses</option><option>Completed</option><option>Pending</option><option>Failed</option><option>Reversed</option></select>
          </div>
        </div>
        {error && <div className="form-error transaction-error"><AlertCircle size={16} />{error}</div>}
        <div className="transaction-list">
          {loading ? (
            <div className="table-empty transaction-list-state">Loading transaction history…</div>
          ) : filtered.length ? (
            filtered.map((transaction) => {
              const isCredit = transaction.direction === 'CREDIT';
              const date = transaction.createdAt ? new Date(transaction.createdAt) : null;
              const status = transaction.status || 'PENDING';

              return (
                <button
                  type="button"
                  key={transaction._id}
                  className="transaction-item"
                  onClick={() => onSelect(transaction)}
                  aria-label={`View ${transaction.description || 'Money transfer'} transaction ${shortId(transaction._id)}`}
                >
                  <span className={`transaction-item-icon ${isCredit ? 'recent-credit' : 'recent-debit'}`}>
                    {isCredit ? <ArrowDownLeft size={19} /> : <ArrowUpRight size={19} />}
                  </span>

                  <span className="transaction-item-main">
                    <span className="transaction-item-heading">
                      <strong>{transaction.description || 'Money transfer'}</strong>
                      <span className={`transaction-type ${isCredit ? 'transaction-credit' : 'transaction-debit'}`}>
                        {isCredit ? 'Credit' : 'Debit'}
                      </span>
                    </span>

                    <span className="transaction-item-meta">
                      <span title={transaction._id}>ID: {shortId(transaction._id)}</span>
                      <span className="transaction-meta-dot" aria-hidden="true">•</span>
                      <span>
                        {date && !Number.isNaN(date.getTime())
                          ? date.toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' })
                          : 'Date unavailable'}
                      </span>
                    </span>
                  </span>

                  <span className="transaction-item-side">
                    <strong className={isCredit ? 'amount-credit' : 'amount-debit'}>
                      {isCredit ? '+' : '−'}{money(transaction.amount)}
                    </strong>
                    <span className={`status-pill ${String(status).toLowerCase()}`}>
                      <i />{status}
                    </span>
                  </span>

                  <ChevronRight size={18} className="transaction-item-chevron" aria-hidden="true" />
                </button>
              );
            })
          ) : (
            <div className="table-empty transaction-list-state">
              <span className="empty-icon"><FileText size={22} /></span>
              <strong>{transactions.length ? 'No matching transactions' : 'No transactions yet'}</strong>
              <p>{transactions.length ? 'Try changing or clearing the filters.' : 'Your welcome credit and completed transfers will appear here.'}</p>
              <button type="button" className="text-action" onClick={clearFilters}>Clear filters</button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function TransferPage({ accounts, balances, token, money, busy, setBusy, onComplete, flash }) {
  const [fromAccount, setFromAccount] = useState('');
  const [toAccount, setToAccount] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState('');
  const [treasury, setTreasury] = useState(null);
  useEffect(() => { if (accounts.length && !fromAccount) setFromAccount(accounts[0]._id); }, [accounts, fromAccount]);
  useEffect(() => {
    let active = true;
    apiRequest('/accounts/treasury', { token })
      .then((data) => { if (active) setTreasury(data.treasury || null); })
      .catch(() => { if (active) setTreasury(null); });
    return () => { active = false; };
  }, [token]);
  const available = Number(balances[fromAccount] || 0);
  const cleanAmount = Number(amount);
  const canReview = Boolean(fromAccount && /^[a-fA-F0-9]{24}$/.test(toAccount) && fromAccount !== toAccount && cleanAmount > 0 && cleanAmount <= available);
  const submitReview = (event) => {
    event.preventDefault(); setError('');
    if (!fromAccount) return setError('Choose a source account.');
    if (!/^[a-fA-F0-9]{24}$/.test(toAccount.trim())) return setError('Enter a valid 24-character destination account ID.');
    if (toAccount.trim() === fromAccount) return setError('The source and destination accounts must be different.');
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) return setError('Enter an amount greater than zero.');
    if (cleanAmount > available) return setError('The amount is more than your available balance.');
    setConfirmOpen(true);
  };
  const confirmTransfer = async () => {
    setBusy(true); setError('');
    try {
      const result = await apiRequest('/transactions/', {
        method: 'POST', token,
        body: { fromAccount, toAccount: toAccount.trim(), amount: cleanAmount, idempotencyKey: (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `cashora-${Date.now()}-${Math.random().toString(16).slice(2)}`) }
      });
      setConfirmOpen(false);
      setAmount(''); setToAccount(''); setNote('');
      await onComplete(result.transaction || result);
    } catch (err) {
      setConfirmOpen(false); setError(err.message); flash(err.message, 'error');
    } finally { setBusy(false); }
  };
  return (
    <div className="page-stack">
      <PageHeading eyebrow="MOVE MONEY WITH EASE" title="Transfer Money" subtitle="Send money securely in three short steps." />
      <div className="transfer-layout">
        <form className="surface-card transfer-form" onSubmit={submitReview}>
          <div className="transfer-form-heading"><span className="transfer-heading-icon"><ArrowLeftRight size={21} /></span><div><h2>New transfer</h2><p>Enter the account and amount details below.</p></div></div>
          <div className="step-label"><span>1</span><strong>From</strong></div>
          <label className="form-field transfer-field"><span className="field-label">Source account</span><select value={fromAccount} onChange={(e) => setFromAccount(e.target.value)} required><option value="">Select source account</option>{accounts.map((account) => <option key={account._id} value={account._id}>{`Account ${shortId(account._id)} · ${money(balances[account._id], account.currency || 'INR')}`}</option>)}</select></label>
          <div className="available-balance"><span>Available balance</span><strong>{money(available)}</strong></div>
          <div className="form-divider" />
          <div className="step-label"><span>2</span><strong>To</strong></div>
          <label className="form-field transfer-field"><span className="field-label">Destination account ID</span><input value={toAccount} onChange={(e) => setToAccount(e.target.value.trim())} placeholder="Enter the 24-character account ID" maxLength={24} required /></label>
          <div className="field-hint">Enter the recipient's Cashora account ID. Check it carefully before continuing.</div>
          {treasury && <div className="treasury-recipient-card"><div><strong>{treasury.name}</strong><small>Use this demo account to test sending money from your account.</small><code>{treasury.accountId}</code></div><button type="button" className="treasury-use-button" onClick={() => setToAccount(String(treasury.accountId))}>Use Treasury</button></div>}
          <div className="form-divider" />
          <div className="step-label"><span>3</span><strong>Amount and note</strong></div>
          <label className="form-field transfer-field"><span className="field-label">Amount (₹)</span><div className="amount-input"><span>₹</span><input type="number" inputMode="decimal" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" required /></div></label>
          <label className="form-field transfer-field"><span className="field-label">Description <span className="optional-label">(optional)</span></span><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What is this transfer for?" maxLength={80} /></label>
          <div className="field-hint">The current transaction API does not save a description; it is shown only during this review.</div>
          {error && <div className="form-error"><AlertCircle size={16} />{error}</div>}
          {!accounts.length && <div className="form-error"><Info size={16} />Create a Cashora account before making a transfer.</div>}
          <button className="btn btn-primary btn-wide" type="submit" disabled={!accounts.length || busy}>Review transfer <ArrowRight size={17} /></button>
          <div className="transfer-footnote"><ShieldCheck size={17} />You will confirm the transfer details before anything is sent.</div>
        </form>
        <aside className="transfer-aside">
          <div className="transfer-summary-card"><div className="eyebrow">TRANSFER SUMMARY</div><h3>Every move,<br />made thoughtfully.</h3><p>Cashora checks account ownership and available funds before processing a transfer.</p><div className="summary-line"><span>From</span><strong>{fromAccount ? shortId(fromAccount) : '—'}</strong></div><div className="summary-line"><span>To</span><strong>{toAccount ? shortId(toAccount) : '—'}</strong></div><div className="summary-line"><span>Description</span><strong>{note || '—'}</strong></div><div className="summary-line"><span>Amount</span><strong>{amount ? money(amount) : '₹0.00'}</strong></div><div className="summary-line summary-total"><span>Balance after</span><strong>{money(Math.max(0, available - (Number(amount) || 0)))}</strong></div></div>
          <div className="security-assurance"><ShieldCheck size={20} /><div><strong>Secure by default</strong><p>Server-side account ownership, balance validation and ledger updates.</p></div></div>
        </aside>
      </div>
      {confirmOpen && <div className="modal-backdrop" role="presentation"><div className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="confirm-transfer-title"><button className="modal-close" aria-label="Close" onClick={() => setConfirmOpen(false)}><X size={19} /></button><span className="modal-icon"><ShieldCheck size={23} /></span><div className="eyebrow">FINAL CHECK</div><h2 id="confirm-transfer-title">Confirm transfer</h2><p>Check the details. A sent transfer may not be reversible.</p><div className="confirm-amount">{money(amount)}</div><div className="confirm-details"><div><span>From</span><strong>{shortId(fromAccount)}</strong></div><div><span>To account ID</span><strong>{shortId(toAccount)}</strong></div><div><span>Description</span><strong>{note || '—'}</strong></div></div><div className="modal-actions"><button className="btn btn-secondary" onClick={() => setConfirmOpen(false)}>Cancel</button><button className="btn btn-primary" onClick={confirmTransfer} disabled={busy}>{busy ? 'Sending…' : 'Confirm and send'} <ArrowUpRight size={17} /></button></div></div></div>}
    </div>
  );
}

function TransactionDetailsPage({ transaction, setPage, money }) {
  if (!transaction) return <div className="page-stack"><PageHeading eyebrow="TRANSFER DETAILS" title="Transaction details" subtitle="Your most recent transfer." /><div className="surface-card large-empty"><span className="empty-icon"><FileText size={23} /></span><h2>No transaction selected</h2><p>Choose a transaction from your history to view its details.</p><button className="btn btn-primary" onClick={() => setPage('Transactions')}>Back to transactions</button></div></div>;
  const date = transaction.createdAt ? new Date(transaction.createdAt) : new Date();
  const status = transaction.status || 'COMPLETED';
  const isCredit = transaction.direction === 'CREDIT';
  return (
    <div className="page-stack">
      <PageHeading eyebrow="TRANSACTION DETAILS" title="Transfer details" subtitle={date.toLocaleString('en-IN', { dateStyle: 'long', timeStyle: 'short' })} actions={<button className="btn btn-secondary" onClick={() => setPage('Transactions')}><ArrowLeft size={16} /> Back to transactions</button>} />
      <div className="transaction-detail-grid"><section className="surface-card detail-main"><div className="detail-status-row"><span className="detail-status-icon"><ArrowUpRight size={22} /></span><span className={`status-pill ${status.toLowerCase()}`}><i />{status}</span></div><div className="detail-amount">{isCredit ? '+' : '−'}{money(transaction.amount)}</div><p className="detail-subtitle">{isCredit ? 'Transfer received' : 'Transfer sent'}</p><div className="timeline"><div className="timeline-item timeline-complete"><span><Check size={13} /></span><div><strong>Transfer requested</strong><small>{date.toLocaleString('en-IN')}</small></div></div><div className="timeline-item timeline-complete"><span><Check size={13} /></span><div><strong>Processed by Cashora</strong><small>{status === 'COMPLETED' ? 'Transfer completed successfully' : status}</small></div></div></div></section>
        <section className="surface-card detail-info"><h2>Details</h2><DetailRow label="Transaction ID" value={transaction._id || transaction.idempotencyKey || '—'} /><DetailRow label="Sender account" value={transaction.fromAccount || '—'} /><DetailRow label="Receiver account" value={transaction.toAccount || '—'} /><DetailRow label="Date" value={date.toLocaleString('en-IN')} /><DetailRow label="Description" value={transaction.description || 'Money transfer'} /><DetailRow label="Type" value={isCredit ? 'Credit' : 'Debit'} /></section></div>
      <div className="info-banner"><Info size={18} /><span>This transaction is recorded in Cashora's transaction and double-entry ledger records.</span></div>
    </div>
  );
}

function DetailRow({ label, value }) { return <div className="detail-row"><span>{label}</span><strong>{value}</strong></div>; }

function ProfilePage({ user, accounts, setPage }) {
  const initials = (user?.name || 'U').split(/\s+/).filter(Boolean).slice(0, 2).map((v) => v[0]).join('').toUpperCase();
  return (
    <div className="page-stack"><PageHeading eyebrow="YOUR DETAILS" title="Profile" subtitle="Your personal and account information." actions={<button className="btn btn-secondary" onClick={() => setPage('Settings')}><Settings size={17} /> Settings</button>} />
      <section className="surface-card profile-summary"><span className="profile-large-avatar">{initials}</span><div><h2>{user?.name || 'Cashora member'}</h2><p>{user?.email || '—'}</p><span className="verified-label"><BadgeCheck size={15} /> Account profile</span></div></section>
      <div className="profile-panels"><section className="surface-card profile-info-card"><h2>Profile details</h2><DetailRow label="Full name" value={user?.name || '—'} /><DetailRow label="Email address" value={user?.email || '—'} /><DetailRow label="User ID" value={user?._id || '—'} /><p className="muted-note">The supplied backend does not expose profile-edit or member-since endpoints.</p></section><section className="surface-card profile-info-card"><div className="section-heading-row"><div><h2>Account information</h2><p>{accounts.length} linked accounts</p></div><button className="inline-link" onClick={() => setPage('My Accounts')}>Manage accounts <ChevronRight size={16} /></button></div>{accounts.length ? accounts.map((account) => <div className="profile-account-row" key={account._id}><span className="profile-account-icon"><Wallet size={18} /></span><div><strong>{shortId(account._id)}</strong><small>{account.currency || 'INR'} · {account.status || 'ACTIVE'}</small></div><span className="status-pill"><i />{account.status || 'ACTIVE'}</span></div>) : <p className="muted-note">No accounts have been created yet.</p>}</section></div>
    </div>
  );
}

function SettingsPage({ hidden, setHidden, logout, flash }) {
  const [receipts, setReceipts] = useState(localStorage.getItem('cashora_email_receipts') !== 'false');
  const [alerts, setAlerts] = useState(localStorage.getItem('cashora_failed_alerts') !== 'false');
  const [passwordExpanded, setPasswordExpanded] = useState(false);
  const savePreference = (key, value, setter) => { setter(value); localStorage.setItem(key, String(value)); flash('Preference saved on this device.'); };
  return (
    <div className="page-stack"><PageHeading eyebrow="PREFERENCES & SECURITY" title="Settings" subtitle="Manage your preferences and account security." />
      <section className="surface-card settings-card"><h2>Personal preferences</h2><div className="setting-row"><div><strong>Hide balances on sign-in</strong><p>Balances stay masked until you reveal them.</p></div><Toggle checked={hidden} onChange={(v) => { setHidden(v); localStorage.setItem('cashora_hide_balances', String(v)); flash('Balance visibility preference saved.'); }} /></div><div className="setting-row"><div><strong>Default currency</strong><p>Balances and transfers are displayed in Indian rupees (INR).</p></div><span className="setting-value">INR (₹)</span></div></section>
      <section className="surface-card settings-card"><h2>Notification preferences</h2><div className="setting-row"><div><strong>Email receipts</strong><p>The backend currently sends email receipts when its email service is configured. This preference is stored locally only.</p></div><Toggle checked={receipts} onChange={(v) => savePreference('cashora_email_receipts', v, setReceipts)} /></div><div className="setting-row"><div><strong>Failed transfer alerts</strong><p>Tell me when a transfer does not go through. This preference is stored locally only.</p></div><Toggle checked={alerts} onChange={(v) => savePreference('cashora_failed_alerts', v, setAlerts)} /></div></section>
      <section className="surface-card settings-card"><h2>Security</h2><div className="setting-row"><div><strong>Signed in on this device</strong><p>Your session ends when you log out.</p></div><button className="btn btn-secondary" onClick={logout}><LogOut size={16} /> Logout</button></div><div className="setting-row"><div><strong>Password management</strong><p>Password changes are not supported by the current backend API.</p></div><button className="btn btn-secondary" onClick={() => setPasswordExpanded((v) => !v)}>{passwordExpanded ? 'Hide details' : 'Learn more'}</button></div>{passwordExpanded && <div className="unsupported-note settings-unsupported"><Info size={18} /><p>There is no password-update route in the supplied backend. No password change will be simulated or stored in the frontend.</p></div>}</section>
    </div>
  );
}

function Toggle({ checked, onChange }) { return <button type="button" role="switch" aria-checked={checked} className={`toggle ${checked ? 'toggle-on' : ''}`} onClick={() => onChange(!checked)}><span /></button>; }

function Toast({ message, type, onClose }) {
  return <div className={`toast toast-${type}`} role="status"><span className="toast-icon">{type === 'error' ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}</span><span>{message}</span><button aria-label="Dismiss notification" onClick={onClose}><X size={17} /></button></div>;
}

createRoot(document.getElementById('root')).render(<App />);
