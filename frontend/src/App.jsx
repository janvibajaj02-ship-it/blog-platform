import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import { ArrowRight, Bell, Bookmark as BookmarkIcon, Check, ChevronUp, Eye, EyeOff, Feather, Heart, LogOut, Menu, Search, Share2, UserRound } from 'lucide-react';
import GithubSlugger from 'github-slugger';
import DictionaryLookup from './DictionaryLookup.jsx';

const MarkdownContent = lazy(() => import('./MarkdownContent.jsx'));

const api = axios.create({
  baseURL: import.meta.env.DEV ? '/api' : (import.meta.env.VITE_API_URL || '/api'),
  withCredentials: true
});
const currentYear = new Date().getFullYear();
const MAX_COMMENT_LENGTH = 1000;
const MAX_STORY_TITLE_LENGTH = 140;
const MAX_STORY_DESCRIPTION_LENGTH = 300;

function toLocalDateTimeInput(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function toScheduledAtIso(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function usePageMetadata({ title, description, image = '', canonicalUrl, type = 'website', publishedAt = '' }) {
  useEffect(() => {
    document.title = title || 'The Thought Journal';
    const setMeta = (key, value, isProperty = false) => {
      const attribute = isProperty ? 'property' : 'name';
      let element = document.head.querySelector(`meta[${attribute}="${key}"]`);
      if (!element) {
        element = document.createElement('meta');
        element.setAttribute(attribute, key);
        document.head.appendChild(element);
      }
      element.setAttribute('content', value || '');
    };
    setMeta('description', description || 'Thoughtful stories for curious minds.');
    setMeta('og:title', title || 'The Thought Journal', true);
    setMeta('og:description', description || 'Thoughtful stories for curious minds.', true);
    setMeta('og:type', type, true);
    setMeta('og:url', canonicalUrl || window.location.href.split('?')[0], true);
    setMeta('og:image', image, true);
    setMeta('twitter:card', image ? 'summary_large_image' : 'summary');
    setMeta('twitter:title', title || 'The Thought Journal');
    setMeta('twitter:description', description || 'Thoughtful stories for curious minds.');
    let canonical = document.head.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = canonicalUrl || window.location.href.split('?')[0];
    setMeta('article:published_time', publishedAt, true);
  }, [title, description, image, canonicalUrl, type, publishedAt]);
}

function getMarkdownHeadings(markdown) {
  const slugger = new GithubSlugger();
  return markdown.split('\n').flatMap(line => {
    const match = line.match(/^(#{2,3})\s+(.+?)\s*#*\s*$/);
    if (!match) return [];
    const title = match[2]
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_~]/g, '')
      .trim();
    return [{ level: match[1].length, title, id: slugger.slug(title) }];
  });
}

const googleErrorMessages = {
  'not-configured': 'Google sign-in is not configured yet. Use email and password for now.',
  'invalid-request': 'The Google sign-in request was invalid. Please try again.',
  'terms-required': 'Please accept the Terms and Conditions to create an account with Google.',
  cancelled: 'Google sign-in was cancelled.',
  'invalid-state': 'The sign-in session expired or could not be verified. Please try again.',
  failed: 'Google sign-in could not be completed. Please try again.',
  'unverified-email': 'Google did not provide a verified email address.',
  'account-exists': 'An account already uses this email. Sign in with its password; account linking is not enabled.',
  'account-not-found': 'No Google account is registered yet. Create an account first.',
  'inactive-account': 'This account is blocked or deactivated.',
  'role-mismatch': 'This Google account has a different role. Select the correct role and try again.'
};

function GoogleAuthCallback({ setUser }) {
  const navigate = useNavigate();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api.get('/auth/me')
      .then(({ data }) => {
        if (!active) return;
        if (!data.user) {
          setError('Google sign-in did not create an active session. Please try again.');
          return;
        }
        setUser(data.user);
        navigate(data.user.role === 'admin' ? '/admin' : data.user.role === 'author' ? '/author' : '/');
      })
      .catch(requestError => {
        if (active) setError(requestError.response?.data?.message || 'Unable to finish Google sign-in.');
      });
    return () => { active = false; };
  }, [navigate, setUser]);
  return <main className="auth-shell"><section className="auth-card"><h1>{error ? 'Sign-in needs attention' : 'Signing you in...'}</h1>{error ? <><div className="notice error" role="alert">{error}</div><Link className="button button-primary auth-submit" to="/login">Return to sign in</Link></> : <p>Please wait while we finish verifying your account.</p>}</section></main>;
}

function Logo() {
  return <Link className="logo" to="/"><span className="logo-mark"><Feather size={20} /></span><span>The Thought <strong>Journal</strong></span></Link>;
}

function ReaderDashboard() {
  const [bookmarks, setBookmarks] = useState([]);
  const [history, setHistory] = useState([]);
  const [following, setFollowing] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    Promise.all([api.get('/bookmarks'), api.get('/users/reading-history'), api.get('/users/following')])
      .then(([saved, recent, followed]) => {
        setBookmarks(saved.data.bookmarks);
        setHistory(recent.data.history);
        setFollowing(followed.data.authors);
      })
      .catch(requestError => setError(requestError.response?.data?.message || 'Unable to load your reading data'))
      .finally(() => setLoading(false));
  }, []);
  const unfollowAuthor = async author => {
    try {
      await api.delete(`/users/author/${author.username}/follow`);
      setFollowing(current => current.filter(item => item._id !== author._id));
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to unfollow author');
    }
  };
  return <main className="page-shell dashboard"><div className="page-heading"><span className="eyebrow">READER SPACE</span><h1>Your reading journal</h1><p>Keep track of stories you saved and recently read.</p></div>{error && <div className="notice error">{error}</div>}<div className="stats-grid"><div className="stat-card"><strong>{bookmarks.length}</strong><span>Saved stories</span></div><div className="stat-card"><strong>{history.length}</strong><span>Recently read</span></div><div className="stat-card"><Link className="reader-action" to="/explore">Explore</Link><span>Discover stories</span></div></div>{loading ? <p className="empty">Loading your reading data...</p> : !error && <><section className="management-section"><h2>Authors you follow</h2>{following.length ? <div className="followed-author-list">{following.map(author => <div className="followed-author" key={author._id}><Link to={`/authors/${author.username}`}>{author.name} <span>@{author.username}</span></Link><button className="button button-ghost" onClick={() => unfollowAuthor(author)}>Unfollow</button></div>)}</div> : <p className="empty">Visit an author profile and follow them to get notified about new stories.</p>}</section><section className="management-section"><div className="section-heading"><h2>Continue reading</h2><Link className="text-link" to="/reading-history">Full history</Link></div>{history.length ? <div className="blog-grid">{history.slice(0, 3).map(blog => <BlogCard key={blog._id} blog={blog} />)}</div> : <p className="empty">Read a published story and it will appear here.</p>}</section></>}</main>;
}

function Navbar({ user, setUser }) {
  const [open, setOpen] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [notificationOwnerId, setNotificationOwnerId] = useState(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationError, setNotificationError] = useState('');
  const navigate = useNavigate();
  const userId = user?.id;
  const loadNotifications = useCallback(async () => {
    if (!userId) return;
    try {
      const { data } = await api.get('/notifications');
      setNotifications(data.notifications);
      setUnreadCount(data.unreadCount);
      setNotificationOwnerId(userId);
      setNotificationError('');
    } catch (error) {
      setNotificationOwnerId(userId);
      setNotificationError(error.response?.data?.message || 'Unable to load notifications');
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) return undefined;
    const initialLoad = window.setTimeout(loadNotifications, 0);
    const timer = window.setInterval(loadNotifications, 30000);
    return () => {
      window.clearTimeout(initialLoad);
      window.clearInterval(timer);
    };
  }, [loadNotifications, userId]);

  const currentNotifications = notificationOwnerId === userId ? notifications : [];
  const currentUnreadCount = notificationOwnerId === userId ? unreadCount : 0;
  const currentNotificationError = notificationOwnerId === userId ? notificationError : '';

  const logout = async () => {
    try {
      await api.post('/auth/logout');
      setUser(null);
      setNotificationsOpen(false);
      navigate('/');
    } catch (error) {
      setLogoutError(error.response?.data?.message || 'Unable to log out. Please try again.');
    }
  };
  const markAllRead = async () => {
    try {
      await api.put('/notifications/read-all');
      setNotifications(current => current.map(notification => ({ ...notification, isRead: true })));
      setUnreadCount(0);
      setNotificationError('');
    } catch (error) {
      setNotificationError(error.response?.data?.message || 'Unable to mark notifications as read');
    }
  };
  const openNotification = async notification => {
    try {
      if (!notification.isRead) {
        await api.put(`/notifications/${notification._id}/read`);
        setNotifications(current => current.map(item => item._id === notification._id ? { ...item, isRead: true } : item));
        setUnreadCount(current => Math.max(0, current - 1));
      }
      setNotificationError('');
      setNotificationsOpen(false);
      const path = notification.type === 'story_submitted'
        ? '/admin'
        : notification.type === 'story_approved' || notification.type === 'story_rejected'
          ? '/author'
          : notification.blog
            ? `/blog/${notification.blog.slug || notification.blog._id}`
            : '/explore';
      navigate(path);
    } catch (error) {
      setNotificationError(error.response?.data?.message || 'Unable to open notification');
    }
  };
  return (
    <header className="navbar">
      <Logo />
      <button className="menu-button" onClick={() => setOpen(!open)} aria-label="Toggle menu"><Menu /></button>
      {logoutError && <div className="notice error" role="alert">{logoutError}</div>}
      <nav className={open ? 'nav-links open' : 'nav-links'}>
        <Link to="/explore" onClick={() => setOpen(false)}>Explore</Link>
        <Link to="/about" onClick={() => setOpen(false)}>About</Link>
        <Link to="/contact" onClick={() => setOpen(false)}>Contact</Link>
        {user ? <>
          {(user.role === 'author' || user.role === 'admin') && <Link to={user.role === 'admin' ? '/admin' : '/author'}>Dashboard</Link>}
          {user.role === 'reader' && <Link to="/reader">My reading</Link>}
          <Link to="/bookmarks">Bookmarks</Link>
          <Link to="/reading-history">History</Link>
          <Link to="/profile">Profile</Link>
          <div className="notification-wrapper">
            <button
              className="notification-trigger"
              type="button"
              aria-label={`Notifications${currentUnreadCount ? `, ${currentUnreadCount} unread` : ''}`}
              aria-expanded={notificationsOpen}
              onClick={() => {
                const nextOpen = !notificationsOpen;
                setNotificationsOpen(nextOpen);
                if (nextOpen) loadNotifications();
              }}
            >
              <Bell size={18} />
              <span>Notifications</span>
              {currentUnreadCount > 0 && <span className="notification-badge">{currentUnreadCount > 99 ? '99+' : currentUnreadCount}</span>}
            </button>
            {notificationsOpen && <section className="notification-panel" aria-label="Notifications">
              <div className="notification-panel-header">
                <strong>Notifications</strong>
                <button type="button" className="notification-mark-read" onClick={markAllRead} disabled={!currentUnreadCount}>
                  <Check size={14} /> Mark all read
                </button>
              </div>
              {currentNotificationError && <p className="notification-error" role="alert">{currentNotificationError}</p>}
              <div className="notification-list">
                {currentNotifications.length ? currentNotifications.map(notification => (
                  <button
                    className={`notification-item${notification.isRead ? '' : ' unread'}`}
                    key={notification._id}
                    type="button"
                    onClick={() => openNotification(notification)}
                  >
                    <strong>{notification.title}</strong>
                    <span>{notification.message}</span>
                    <small>{new Date(notification.createdAt).toLocaleString()}</small>
                  </button>
                )) : !currentNotificationError && <p className="notification-empty">No notifications yet.</p>}
              </div>
            </section>}
          </div>
          <Link className="navbar-avatar" to="/profile" aria-label="Open your profile">
            {user.profileImage
              ? <img src={user.profileImage} alt="" />
              : <UserRound size={18} />}
          </Link>
          <button className="nav-icon" onClick={logout} title="Logout"><LogOut size={18} /></button>
        </> : <>
          <Link className="button button-ghost" to="/login">Sign in</Link>
          <Link className="button button-primary" to="/register">Join us</Link>
        </>}
      </nav>
    </header>
  );
}

function getWordCount(content = '') {
  return content.trim().split(/\s+/).filter(Boolean).length;
}

function getReadingMinutes(content = '') {
  return Math.max(1, Math.ceil(getWordCount(content) / 200));
}

function BlogCard({ blog }) {
  const readingMinutes = getReadingMinutes(blog.content || '');
  return (
    <article className="blog-card">
      <Link className="card-image" to={`/blog/${blog.slug || blog._id}`}>
        {blog.coverImage ? <img src={blog.coverImage} alt="" /> : <div className="image-fallback"><Feather /></div>}
      </Link>
      <div className="card-content">
        <div className="card-labels"><Link className="category" to={`/categories/${encodeURIComponent(blog.category)}`}>{blog.category}</Link>{blog.isFeatured && <span className="featured-label">Editor's pick</span>}</div>
        <Link to={`/blog/${blog.slug || blog._id}`}><h3>{blog.title}</h3></Link>
        <p>{blog.description}</p>
        {blog.tags?.length > 0 && <div className="card-tags">{blog.tags.slice(0, 3).map(tag => <Link key={tag} to={`/tags/${encodeURIComponent(tag)}`}>#{tag}</Link>)}</div>}
        <div className="card-meta"><Link to={`/authors/${blog.author?.username || ''}`}>{blog.author?.name || 'The Thought Journal'}</Link><span>{readingMinutes} min read</span><span>{new Date(blog.publishedAt || blog.createdAt).toLocaleDateString()}</span></div>
      </div>
    </article>
  );
}

function Home() {
  usePageMetadata({
    title: 'The Thought Journal | Ideas worth sharing',
    description: 'Read thoughtful stories, share your perspective, and discover ideas worth sharing.'
  });
  const [blogs, setBlogs] = useState([]);
  const [categories, setCategories] = useState([]);
  const [category, setCategory] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [categoriesError, setCategoriesError] = useState('');
  useEffect(() => {
    let active = true;
    api.get('/blogs', { params: { limit: 6, category } })
      .then(({ data }) => {
        if (active) setBlogs(data.blogs);
      })
      .catch(requestError => {
        if (active) {
          setBlogs([]);
          setError(requestError.response?.data?.message || 'Unable to load stories. Please try again.');
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [category]);
  const filterByCategory = value => {
    setError('');
    setLoading(true);
    setCategory(value);
  };
  useEffect(() => {
    let active = true;
    api.get('/blogs/categories')
      .then(({ data }) => { if (active) setCategories(data.categories); })
      .catch(requestError => {
        if (active) {
          setCategories([]);
          setCategoriesError(requestError.response?.data?.message || 'Unable to load blog types.');
        }
      });
    return () => { active = false; };
  }, []);
  return (
    <main>
      <section className="hero-section">
        <div className="hero-copy">
          <span className="eyebrow">A SPACE FOR CURIOUS MINDS</span>
          <h1>Ideas worth<br /><em>sharing.</em></h1>
          <p>Read thoughtful stories, share your perspective, and become part of a community that values meaningful conversation.</p>
          <div className="hero-actions"><Link className="button button-primary" to="/explore">Start reading <ArrowRight size={17} /></Link><Link className="text-link" to="/register">Write with us</Link></div>
        </div>
        <div className="hero-art" aria-label="Writing journal illustration">
          <div className="sun"></div><div className="journal"><div className="journal-line"></div><div className="journal-line short"></div><div className="journal-line"></div></div><div className="pencil"></div><div className="leaf leaf-one"></div><div className="leaf leaf-two"></div>
        </div>
      </section>
      <section className="content-section">
        <div className="section-heading"><div><span className="eyebrow">EDITOR'S PICKS</span><h2>Latest stories</h2></div><div className="story-section-controls"><select aria-label="Filter homepage stories by type" value={category} onChange={event => filterByCategory(event.target.value)}><option value="">All blog types</option>{categories.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}</select><Link className="text-link" to="/explore">View all <ArrowRight size={15} /></Link></div></div>
        {categoriesError && <div className="notice error">{categoriesError}</div>}
        {error ? <div className="notice error">{error}</div> : loading ? <p className="empty">Loading stories...</p> : blogs.length ? <div className="blog-grid">{blogs.map(blog => <BlogCard key={blog._id} blog={blog} />)}</div> : <p className="empty">No blogs published yet.</p>}
      </section>
    </main>
  );
}

function CategoryStories() {
  const { category } = useParams();
  return <Explore key={`category-${category}`} initialCategory={category} />;
}

function TagStories() {
  const { tag } = useParams();
  return <Explore key={`tag-${tag}`} initialTag={tag} />;
}

function Explore({ initialTag = '', initialCategory = '' }) {
  usePageMetadata({
    title: initialTag ? `#${initialTag} stories | The Thought Journal` : initialCategory ? `${initialCategory} stories | The Thought Journal` : 'Explore stories | The Thought Journal',
    description: 'Explore thoughtful stories by topic, tag, or search.',
    canonicalUrl: `${window.location.origin}${initialTag ? `/tags/${encodeURIComponent(initialTag)}` : initialCategory ? `/categories/${encodeURIComponent(initialCategory)}` : '/explore'}`
  });
  const [blogs, setBlogs] = useState([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState(initialCategory);
  const [tag, setTag] = useState(initialTag);
  const [categories, setCategories] = useState([]);
  const [tags, setTags] = useState([]);
  const [sort, setSort] = useState('latest');
  const [filters, setFilters] = useState({ search: '', category: initialCategory, tag: initialTag });
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [categoriesError, setCategoriesError] = useState('');
  useEffect(() => {
    api.get('/blogs', { params: { ...filters, sort, page, limit: 9 } })
      .then(({ data }) => {
        setBlogs(data.blogs);
        setPages(data.pagination.pages);
      })
      .catch(requestError => {
        setBlogs([]);
        setError(requestError.response?.data?.message || 'Unable to load stories. Please try again.');
      })
      .finally(() => setLoading(false));
  }, [filters, page, sort]);
  useEffect(() => {
    api.get('/blogs/categories')
      .then(({ data }) => setCategories(data.categories))
      .catch(requestError => {
        setCategories([]);
        setCategoriesError(requestError.response?.data?.message || 'Unable to load categories.');
      });
  }, []);
  useEffect(() => {
    api.get('/blogs/tags')
      .then(({ data }) => setTags(data.tags))
      .catch(requestError => {
        setTags([]);
        setCategoriesError(requestError.response?.data?.message || 'Unable to load story tags.');
      });
  }, []);
  const searchStories = () => {
    setLoading(true);
    setError('');
    setPage(1);
    setFilters({ search, category, tag });
  };
  const changeSort = value => {
    setLoading(true);
    setError('');
    setSort(value);
    setFilters({ search, category, tag });
  };
  const changePage = nextPage => {
    setLoading(true);
    setError('');
    setPage(nextPage);
  };
  return (
    <main className="page-shell">
      <div className="page-heading"><span className="eyebrow">DISCOVER</span><h1>{initialTag ? `Stories tagged ${initialTag}` : initialCategory ? `${initialCategory} stories` : 'Explore stories'}</h1></div>
      {categoriesError && <div className="notice error">{categoriesError}</div>}
      <div className="filter-bar">
        <div className="search-box"><Search size={18} /><input value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => e.key === 'Enter' && searchStories()} placeholder="Search stories" /></div>
        <select aria-label="Filter by blog type" value={category} onChange={e => setCategory(e.target.value)}><option value="">All blog types</option>{categories.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}</select>
        <select aria-label="Filter by tag" value={tag} onChange={e => setTag(e.target.value)}><option value="">All tags</option>{tags.map(item => <option key={item} value={item}>{item}</option>)}</select>
        <select value={sort} onChange={e => changeSort(e.target.value)}><option value="latest">Latest</option><option value="popular">Popular</option></select>
        <button className="button button-primary" onClick={searchStories}>Search</button>
      </div>
      {error ? <div className="notice error">{error}</div> : loading ? <p className="empty">Loading...</p> : blogs.length ? <><div className="blog-grid">{blogs.map(blog => <BlogCard key={blog._id} blog={blog} />)}</div>{pages > 1 && <div className="pagination"><button className="button button-ghost" disabled={page <= 1} onClick={() => changePage(page - 1)}>Previous</button><span>Page {page} of {pages}</span><button className="button button-ghost" disabled={page >= pages} onClick={() => changePage(page + 1)}>Next</button></div>}</> : <p className="empty">No blogs published yet.</p>}
    </main>
  );
}

function AuthPage({ mode, setUser }) {
  const navigate = useNavigate();
  const requestedRole = new URLSearchParams(window.location.search).get('role');
  const initialRole = mode === 'login' && ['reader', 'author', 'admin'].includes(requestedRole) ? requestedRole : 'reader';
  const [role, setRole] = useState(initialRole);
  const [form, setForm] = useState({ name: '', username: '', email: '', password: '', confirmPassword: '', acceptedTerms: false });
  const [error, setError] = useState(() => {
    const googleError = new URLSearchParams(window.location.search).get('googleError');
    return googleErrorMessages[googleError] || '';
  });
  const [success, setSuccess] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const passwordChecks = [form.password.length >= 8, /[a-z]/.test(form.password), /[A-Z]/.test(form.password), /\d/.test(form.password)];
  const passwordStrength = passwordChecks.filter(Boolean).length;
  const strengthLabels = ['Not entered', 'Weak', 'Fair', 'Good', 'Strong'];
  const submit = async e => {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      if (mode === 'register') {
        const { data } = await api.post('/auth/register', { ...form, role });
        setSuccess(data.message);
      } else {
        const { data } = await api.post('/auth/login', { identifier: form.email, password: form.password, selectedRole: role, rememberMe });
        setUser(data.user);
        navigate(data.user.role === 'admin' ? '/admin' : data.user.role === 'author' ? '/author' : '/');
      }
    } catch (err) { setError(err.response?.data?.message || 'Something went wrong'); }
  };
  const continueWithGoogle = () => {
    setError('');
    if (mode === 'register' && !form.acceptedTerms) {
      setError(googleErrorMessages['terms-required']);
      return;
    }
    const params = new URLSearchParams({ mode, role });
    if (mode === 'register') params.set('termsAccepted', 'true');
    window.location.assign(`${api.defaults.baseURL}/auth/google?${params.toString()}`);
  };
  return (
    <main className="auth-shell">
      <section className="auth-card">
        <Logo /><h1>{mode === 'register' ? 'Join the journal' : 'Welcome back'}</h1><p>{mode === 'register' ? 'Create an account and start sharing.' : 'Continue your reading journey.'}</p>
        {error && <div className="notice error" role="alert">{error}</div>}
        {success && <div className="notice success">{success}</div>}
        <form onSubmit={submit}>
          <div className="role-selector">{['reader', 'author', ...(mode === 'login' ? ['admin'] : [])].map(item => <button type="button" key={item} className={role === item ? 'active' : ''} onClick={() => setRole(item)}>{item}</button>)}</div>
          {mode === 'register' && <><label>Full name<input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label><label>Username<input required value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} /></label></>}
          <label>{mode === 'register' ? 'Email' : 'Email or username'}<input required type={mode === 'register' ? 'email' : 'text'} value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></label>
          <label>Password<span className="password-input"><input required minLength="8" maxLength="72" type={showPassword ? 'text' : 'password'} value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} /><button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></span></label>
          {mode === 'register' && <><div className="password-strength" aria-live="polite"><span style={{ width: `${passwordStrength * 25}%` }}></span></div><small className="password-help">Password strength: {strengthLabels[passwordStrength]}. Use 8+ characters with uppercase, lowercase and a number.</small></>}
          {mode === 'register' && <label>Confirm password<input required type={showPassword ? 'text' : 'password'} value={form.confirmPassword} onChange={e => setForm({ ...form, confirmPassword: e.target.value })} /></label>}
          {mode === 'register' && <label className="terms-field"><input type="checkbox" checked={form.acceptedTerms} onChange={e => setForm({ ...form, acceptedTerms: e.target.checked })} required /><span>I agree to the <Link to="/terms">Terms and Conditions</Link></span></label>}
          {mode === 'login' && <label className="terms-field"><input type="checkbox" checked={rememberMe} onChange={e => setRememberMe(e.target.checked)} /><span>Remember me for 30 days</span></label>}
          <button className="button button-primary auth-submit" type="submit" disabled={mode === 'register' && Boolean(success)}>{mode === 'register' ? 'Create account' : 'Sign in'}</button>
        </form>
        <div className="auth-divider"><span>or</span></div>
        <button className="button button-google auth-submit" type="button" onClick={continueWithGoogle}>Continue with Google</button>
        {mode === 'register' && success && <p className="auth-switch"><Link to={`/login?role=${role}`}>Proceed to Login</Link></p>}
        {mode === 'login' && <p className="auth-switch"><Link to="/forgot-password">Forgot password?</Link></p>}
        <p className="auth-switch">{mode === 'register' ? <>Already have an account? <Link to="/login">Sign in</Link></> : <>New here? <Link to="/register">Create an account</Link></>}</p>
      </section>
    </main>
  );
}

function BlogDetails({ user }) {
  const { id } = useParams();
  const [storyResult, setStoryResult] = useState({ id: null, blog: null, error: '' });
  const [comments, setComments] = useState([]);
  const [commentSort, setCommentSort] = useState('newest');
  const [text, setText] = useState('');
  const [engagement, setEngagement] = useState({ likeCount: 0, commentCount: 0, liked: false, bookmarked: false });
  const [related, setRelated] = useState([]);
  const [dictionaryWord, setDictionaryWord] = useState('');
  const [readingProgress, setReadingProgress] = useState(0);
  const [replyTo, setReplyTo] = useState(null);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const articleBodyRef = useRef(null);
  const loadComments = useCallback(blogId => api.get(`/comments/${blogId}`).then(({ data }) => setComments(data.comments)), []);
  useEffect(() => {
    let active = true;
    api.get(`/blogs/${id}`)
      .then(({ data }) => {
        if (!active) return;
        const blog = data.blog;
        setError('');
        setComments([]);
        setRelated([]);
        setStoryResult({ id, blog, error: '' });
        loadComments(blog._id).catch(requestError => {
          if (active) setError(requestError.response?.data?.message || 'Unable to load comments');
        });
        api.get(`/blogs/${blog._id}/engagement`)
          .then(({ data: engagementData }) => { if (active) setEngagement(engagementData); })
          .catch(requestError => { if (active) setError(requestError.response?.data?.message || 'Unable to load story reactions'); });
        api.get(`/blogs/${blog._id}/related`)
          .then(({ data: relatedData }) => { if (active) setRelated(relatedData.blogs); })
          .catch(requestError => { if (active) setError(requestError.response?.data?.message || 'Unable to load related stories'); });
      })
      .catch(requestError => {
        if (active) setStoryResult({ id, blog: null, error: requestError.response?.data?.message || 'Unable to load story' });
      });
    return () => { active = false; };
  }, [id, loadComments]);
  useEffect(() => {
    const articleBody = articleBodyRef.current;
    if (!articleBody) return undefined;

    let frame = 0;
    const updateProgress = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const articleTop = window.scrollY + articleBody.getBoundingClientRect().top;
        const viewportBottom = window.scrollY + window.innerHeight;
        const articleHeight = articleBody.offsetHeight;
        const progress = articleHeight
          ? Math.min(100, Math.max(0, ((viewportBottom - articleTop) / articleHeight) * 100))
          : 0;
        setReadingProgress(Math.round(progress));
      });
    };

    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateProgress);
    resizeObserver?.observe(articleBody);
    window.addEventListener('scroll', updateProgress, { passive: true });
    window.addEventListener('resize', updateProgress);
    updateProgress();

    return () => {
      cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      window.removeEventListener('scroll', updateProgress);
      window.removeEventListener('resize', updateProgress);
    };
  }, [id, storyResult.blog]);
  const submitComment = async (e, parentComment = null) => {
    e.preventDefault();
    if (!text.trim()) return;
    if (text.length > MAX_COMMENT_LENGTH) {
      setError(`Comments can be up to ${MAX_COMMENT_LENGTH} characters.`);
      return;
    }
    try {
      await api.post('/comments', { blogId: blog._id, text, parentComment });
      setText('');
      setReplyTo(null);
      setNotice('Your comment is awaiting administrator approval');
      await loadComments(blog._id);
      const { data } = await api.get(`/blogs/${blog._id}/engagement`);
      setEngagement(data);
    } catch (error) { setError(error.response?.data?.message || 'Please sign in to comment'); }
  };
  const toggleLike = async () => {
    try {
      if (engagement.liked) await api.delete(`/blogs/${blog._id}/like`);
      else await api.post(`/blogs/${blog._id}/like`);
      const { data } = await api.get(`/blogs/${blog._id}/engagement`);
      setEngagement(data);
    } catch (error) { setError(error.response?.data?.message || 'Please sign in to like'); }
  };
  const toggleBookmark = async () => {
    try {
      if (engagement.bookmarked) await api.delete(`/bookmarks/${blog._id}`);
      else await api.post(`/bookmarks/${blog._id}`);
      const { data } = await api.get(`/blogs/${blog._id}/engagement`);
      setEngagement(data);
    } catch (error) { setError(error.response?.data?.message || 'Please sign in to bookmark'); }
  };
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: blog.title, url: window.location.href });
      else {
        await navigator.clipboard.writeText(window.location.href);
        setNotice('Story link copied');
      }
    } catch (error) {
      if (error.name !== 'AbortError') setError('Unable to share this story');
    }
  };
  const canManage = comment => user && (user.role === 'admin' || user.id === comment.user?._id);
  const saveCommentEdit = async (event, commentId) => {
    event.preventDefault();
    if (editing.text.length > MAX_COMMENT_LENGTH) {
      setError(`Comments can be up to ${MAX_COMMENT_LENGTH} characters.`);
      return;
    }
    try {
      await api.put(`/comments/${commentId}`, { text: editing.text });
      setEditing(null);
      setNotice('Comment updated and submitted for approval');
      await loadComments(blog._id);
    } catch (error) { setError(error.response?.data?.message || 'Unable to edit comment'); }
  };
  const deleteComment = async comment => {
    if (!window.confirm('Delete this comment?')) return;
    try {
      await api.delete(`/comments/${comment._id}`);
      setNotice('Comment deleted');
      await loadComments(blog._id);
    } catch (error) { setError(error.response?.data?.message || 'Unable to delete comment'); }
  };
  const openDictionaryLookup = event => {
    const wordButton = event.target instanceof Element ? event.target.closest('[data-word]') : null;
    if (wordButton && event.currentTarget.contains(wordButton)) setDictionaryWord(wordButton.dataset.word);
  };
  const scrollToTop = () => {
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  };
  const blog = storyResult.id === id ? storyResult.blog : null;
  usePageMetadata({
    title: blog ? `${blog.title} | The Thought Journal` : 'Story | The Thought Journal',
    description: blog?.description,
    image: blog?.coverImage,
    canonicalUrl: blog ? `${window.location.origin}/blog/${blog.slug || blog._id}` : undefined,
    type: blog ? 'article' : 'website',
    publishedAt: blog?.publishedAt || blog?.createdAt || ''
  });
  if (!blog) return <main className="page-shell"><p className="empty">{(storyResult.id === id && storyResult.error) || 'Loading story...'}</p></main>;
  const topLevelComments = comments.filter(comment => !comment.parentComment);
  const sortComments = items => [...items].sort((left, right) => {
    const difference = new Date(left.createdAt || 0).getTime() - new Date(right.createdAt || 0).getTime();
    return commentSort === 'oldest' ? difference : -difference;
  });
  const sortedTopLevelComments = sortComments(topLevelComments);
  const headings = getMarkdownHeadings(blog.content);
  const readingMinutes = getReadingMinutes(blog.content);
  const renderComment = (comment, depth = 0) => {
    const replies = sortComments(comments.filter(reply => reply.parentComment === comment._id));
    return <div className={depth ? 'comment-reply' : 'comment'} key={comment._id} style={depth ? { marginLeft: `${Math.min(depth * 18, 72)}px` } : undefined}>
      {editing?._id === comment._id
        ? <form onSubmit={event => saveCommentEdit(event, comment._id)}><textarea value={editing.text} maxLength={MAX_COMMENT_LENGTH} onChange={event => setEditing({ ...editing, text: event.target.value })} /><small className={`comment-character-count${editing.text.length >= MAX_COMMENT_LENGTH ? ' at-limit' : ''}`}>{editing.text.length}/{MAX_COMMENT_LENGTH} characters</small><button className="table-button">Save</button><button type="button" className="table-button" onClick={() => setEditing(null)}>Cancel</button></form>
        : <><strong>{comment.user?.name}</strong><p>{comment.text}</p>{canManage(comment) && <><button className="table-button" onClick={() => setEditing({ _id: comment._id, text: comment.text })}>Edit</button><button className="table-button danger" onClick={() => deleteComment(comment)}>Delete</button></>}<button className="table-button" onClick={() => { setReplyTo(comment._id); setText(''); }}>Reply</button></>}
      {replyTo === comment._id && <form className="reply-form" onSubmit={event => submitComment(event, comment._id)}><textarea value={text} maxLength={MAX_COMMENT_LENGTH} onChange={event => setText(event.target.value)} placeholder={`Reply to ${comment.user?.name || 'reader'}...`} /><small className={`comment-character-count${text.length >= MAX_COMMENT_LENGTH ? ' at-limit' : ''}`}>{text.length}/{MAX_COMMENT_LENGTH} characters</small><button className="button button-primary">Post reply</button><button type="button" className="table-button" onClick={() => setReplyTo(null)}>Cancel</button></form>}
      {replies.map(reply => renderComment(reply, depth + 1))}
    </div>;
  };
  return (
    <main className="article-shell">
      <div className="reading-progress" role="progressbar" aria-label="Story reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={readingProgress} aria-valuetext={`${readingProgress}%`}>
        <span style={{ transform: `scaleX(${readingProgress / 100})` }} />
      </div>
      <span className="category">{blog.category}</span><h1>{blog.title}</h1><p className="article-description">{blog.description}</p>
      <div className="article-author"><UserRound size={18} /> <Link to={`/authors/${blog.author?.username}`}>{blog.author?.name}</Link> · {new Date(blog.publishedAt || blog.createdAt).toLocaleDateString()} · {readingMinutes} min read · {blog.views} views</div>
      {blog.coverImage && <img className="article-cover" src={blog.coverImage} alt={blog.title} />}
      {blog.tags?.length > 0 && <div className="article-tags">{blog.tags.map(tag => <Link key={tag} to={`/tags/${encodeURIComponent(tag)}`}>#{tag}</Link>)}</div>}
      {headings.length > 0 && <nav className="table-of-contents" aria-label="Table of contents"><h2>In this story</h2><ol>{headings.map(heading => <li className={heading.level === 3 ? 'toc-subheading' : ''} key={heading.id}><a href={`#${heading.id}`}>{heading.title}</a></li>)}</ol></nav>}
      <article className="article-body" ref={articleBodyRef} onClick={openDictionaryLookup}><Suspense fallback={<p className="empty">Loading story content...</p>}><MarkdownContent content={blog.content} dictionaryWords /></Suspense></article>
      {dictionaryWord && <DictionaryLookup key={dictionaryWord} word={dictionaryWord} onClose={() => setDictionaryWord('')} />}
      <div className="article-actions">
        <button className={engagement.liked ? 'active' : ''} onClick={toggleLike}><Heart size={16} /> {engagement.liked ? 'Liked' : 'Like'} · {engagement.likeCount}</button>
        <button className={engagement.bookmarked ? 'active' : ''} onClick={toggleBookmark}><BookmarkIcon size={16} /> {engagement.bookmarked ? 'Saved' : 'Bookmark'}</button>
        <button onClick={share}><Share2 size={16} /> Share</button>
      </div>
      {error && <div className="notice error">{error}</div>}
      {notice && <div className="notice success">{notice}</div>}
      {readingProgress > 5 && <button className="back-to-top" type="button" onClick={scrollToTop} aria-label="Back to top"><ChevronUp size={20} /><span>Top</span></button>}
      <section className="comments">
        <div className="comments-heading">
          <h2>Conversation · {engagement.commentCount}</h2>
          <label className="comments-sort">Sort comments
            <select value={commentSort} onChange={event => setCommentSort(event.target.value)}>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </label>
        </div>
        <form onSubmit={event => submitComment(event)}><textarea value={text} maxLength={MAX_COMMENT_LENGTH} onChange={event => setText(event.target.value)} placeholder="Share a thoughtful response..." /><small className={`comment-character-count${text.length >= MAX_COMMENT_LENGTH ? ' at-limit' : ''}`}>{text.length}/{MAX_COMMENT_LENGTH} characters</small><button className="button button-primary" type="submit" disabled={!text.trim()}>Post comment</button></form>
        {sortedTopLevelComments.map(comment => renderComment(comment))}
      </section>
      {related.length > 0 && <section className="related-stories"><h2>Related stories</h2><div className="blog-grid">{related.map(item => <BlogCard key={item._id} blog={item} />)}</div></section>}
    </main>
  );
}

function AuthorProfile({ user }) {
  const { username } = useParams();
  const [author, setAuthor] = useState(null);
  const [blogs, setBlogs] = useState([]);
  const [error, setError] = useState('');
  const [followError, setFollowError] = useState('');
  const [followAuthRequired, setFollowAuthRequired] = useState(false);
  const [followerCount, setFollowerCount] = useState(0);
  const [followState, setFollowState] = useState({ key: '', following: false });
  const [followBusy, setFollowBusy] = useState(false);
  const followStateKey = `${user?.id || 'guest'}:${username}`;
  const isFollowing = user?.role === 'reader' &&
    followState.key === followStateKey &&
    followState.following;
  useEffect(() => {
    let active = true;
    api.get(`/users/author/${username}`).then(({ data }) => {
      if (!active) return;
      setAuthor(data.author);
      setBlogs(data.blogs);
      setFollowerCount(data.followerCount);
    }).catch(requestError => {
      if (active) setError(requestError.response?.data?.message || 'Unable to load author');
    });
    if (user?.role === 'reader') {
      api.get(`/users/author/${username}/follow-status`)
        .then(({ data }) => {
          if (!active) return;
          setFollowState({ key: `${user.id}:${username}`, following: data.following });
          setFollowAuthRequired(false);
          setFollowError('');
        })
        .catch(requestError => {
          if (!active) return;
          if (requestError.response?.status === 401) setFollowAuthRequired(true);
          else setFollowError(requestError.response?.data?.message || 'Unable to load follow status');
        });
    }
    return () => { active = false; };
  }, [username, user?.id, user?.role]);
  const toggleFollow = async () => {
    setFollowBusy(true);
    setFollowError('');
    try {
      if (isFollowing) {
        await api.delete(`/users/author/${username}/follow`);
        setFollowState({ key: followStateKey, following: false });
        setFollowerCount(count => Math.max(0, count - 1));
      } else {
        await api.post(`/users/author/${username}/follow`);
        setFollowState({ key: followStateKey, following: true });
        setFollowerCount(count => count + 1);
      }
    } catch (requestError) {
      if (requestError.response?.status === 401) setFollowAuthRequired(true);
      else setFollowError(requestError.response?.data?.message || 'Unable to update follow status');
    } finally {
      setFollowBusy(false);
    }
  };
  if (error) return <main className="page-shell"><p className="empty">{error}</p></main>;
  if (!author) return <main className="page-shell"><p className="empty">Loading author...</p></main>;
  return <main className="page-shell author-profile"><span className="eyebrow">AUTHOR</span><h1>{author.name}</h1><p>@{author.username}</p>{author.bio && <p className="author-bio">{author.bio}</p>}<div className="author-follow-actions"><span>{followerCount} followers</span>{user?.role === 'reader' && !followAuthRequired ? <button className="button button-primary" disabled={followBusy} onClick={toggleFollow}>{followBusy ? 'Updating...' : isFollowing ? 'Following' : 'Follow author'}</button> : (!user || followAuthRequired) && <Link className="button button-ghost" to="/login">Sign in to follow</Link>}</div>{followError && <div className="notice error" role="alert">{followError}</div>}<section className="management-section"><h2>Published stories</h2>{blogs.length ? <div className="blog-grid">{blogs.map(blog => <BlogCard key={blog._id} blog={blog} />)}</div> : <p className="empty">This author has no published stories yet.</p>}</section></main>;
}

function AuthorDashboard() {
  const [form, setForm] = useState({ title: '', description: '', content: '', category: 'General', tags: '', coverImage: '', coverImagePublicId: '', scheduledAt: '' });
  const [message, setMessage] = useState('');
  const [messageType, setMessageType] = useState('success');
  const [stats, setStats] = useState(null);
  const [blogs, setBlogs] = useState([]);
  const [blogStatusFilter, setBlogStatusFilter] = useState('all');
  const [blogSearchTerm, setBlogSearchTerm] = useState('');
  const [categories, setCategories] = useState([]);
  const [editingId, setEditingId] = useState(null);
  const [draftId, setDraftId] = useState(null);
  const [editingStatus, setEditingStatus] = useState(null);
  const [selectedBlogIds, setSelectedBlogIds] = useState([]);
  const [autoSaveStatus, setAutoSaveStatus] = useState('');
  const [autoSaving, setAutoSaving] = useState(false);
  const [autoSaveRevision, setAutoSaveRevision] = useState(0);
  const [preview, setPreview] = useState(false);
  const autoSaveInFlight = useRef(false);
  const lastAutoSavedForm = useRef('');
  const formRef = useRef(form);
  const wordCount = getWordCount(form.content);
  const readingMinutes = wordCount ? getReadingMinutes(form.content) : 0;
  const loadBlogs = useCallback(() => {
    api.get('/blogs/mine').then(({ data }) => {
      setStats(data.stats);
      setBlogs(data.blogs);
    }).catch(error => {
      setStats(null);
      setMessage(error.response?.data?.message || 'Unable to load your stories');
      setMessageType('error');
    });
  }, []);
  useEffect(() => {
    loadBlogs();
    api.get('/blogs/categories')
      .then(({ data }) => setCategories(data.categories))
      .catch(error => {
        setCategories([]);
        setMessage(error.response?.data?.message || 'Unable to load categories');
        setMessageType('error');
      });
  }, [loadBlogs]);
  useEffect(() => {
    formRef.current = form;
  }, [form]);
  useEffect(() => {
    if ((editingId && editingStatus !== 'draft') || !form.title.trim() || !form.description.trim() || !form.content.trim()) return undefined;
    const snapshot = form;
    const snapshotSignature = JSON.stringify(snapshot);
    if (lastAutoSavedForm.current === snapshotSignature) return undefined;
    const timer = setTimeout(async () => {
      if (autoSaveInFlight.current) return;
      autoSaveInFlight.current = true;
      setAutoSaving(true);
      setAutoSaveStatus('Saving draft...');
      const targetId = editingId || draftId;
      const payload = { ...snapshot, tags: snapshot.tags.split(',').map(tag => tag.trim()).filter(Boolean), status: 'draft', scheduledAt: toScheduledAtIso(snapshot.scheduledAt) };
      try {
        const { data } = targetId
          ? await api.put(`/blogs/${targetId}`, payload)
          : await api.post('/blogs', payload);
        if (!targetId) {
          setDraftId(data.blog._id);
          loadBlogs();
        }
        lastAutoSavedForm.current = snapshotSignature;
        if (JSON.stringify(formRef.current) !== JSON.stringify(snapshot)) {
          setAutoSaveRevision(revision => revision + 1);
        } else {
          setAutoSaveStatus(`Draft auto-saved at ${new Date().toLocaleTimeString()}`);
        }
      } catch (error) {
        setAutoSaveStatus(error.response?.data?.message || 'Auto-save failed. Save your draft manually.');
      } finally {
        autoSaveInFlight.current = false;
        setAutoSaving(false);
      }
    }, 1200);
    return () => clearTimeout(timer);
  }, [form, editingId, editingStatus, draftId, autoSaveRevision, loadBlogs]);
  const updateForm = (field, value) => {
    setForm(current => ({ ...current, [field]: value }));
    setAutoSaveStatus('Changes will auto-save when required fields are filled.');
  };
  const resetForm = () => {
    setForm({ title: '', description: '', content: '', category: categories[0]?.name || 'General', tags: '', coverImage: '', coverImagePublicId: '', scheduledAt: '' });
    setEditingId(null);
    setDraftId(null);
    setEditingStatus(null);
    setAutoSaveStatus('');
    lastAutoSavedForm.current = '';
    setPreview(false);
  };
  const save = async (e, status) => {
    e.preventDefault();
    if (autoSaveInFlight.current) {
      setMessage('Please wait for the current auto-save to finish.');
      setMessageType('error');
      return;
    }
    setMessage('');
    const payload = {
      ...form,
      tags: form.tags.split(',').map(tag => tag.trim()).filter(Boolean),
      scheduledAt: toScheduledAtIso(form.scheduledAt),
      status
    };
    if (status === 'published' && payload.scheduledAt && new Date(payload.scheduledAt) <= new Date()) {
      setMessage('Choose a future date and time for scheduled publishing.');
      setMessageType('error');
      return;
    }
    try {
      const targetId = editingId || draftId;
      const { data } = targetId
        ? await api.put(`/blogs/${targetId}`, payload)
        : await api.post('/blogs', payload);
      setMessage(status === 'published'
        ? (payload.scheduledAt ? 'Story submitted for approval and scheduled' : 'Story submitted for admin approval')
        : (data.message || 'Draft saved'));
      setMessageType('success');
      resetForm();
      loadBlogs();
    } catch (error) {
      setMessage(error.response?.data?.message || 'Unable to save story');
      setMessageType('error');
    }
  };
  const edit = blog => {
    setEditingId(blog._id);
    setDraftId(null);
    setEditingStatus(blog.status);
    setAutoSaveStatus('');
    lastAutoSavedForm.current = '';
    setForm({
      title: blog.title,
      description: blog.description,
      content: blog.content,
      category: blog.category,
      tags: (blog.tags || []).join(', '),
      coverImage: blog.coverImage || '',
      coverImagePublicId: blog.coverImagePublicId || '',
      scheduledAt: toLocalDateTimeInput(blog.scheduledAt)
    });
    setPreview(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const publishExisting = async blog => {
    try {
      await api.put(`/blogs/${blog._id}`, { status: 'published' });
      setMessage('Story submitted for admin approval');
      setMessageType('success');
      loadBlogs();
    } catch (error) {
      setMessage(error.response?.data?.message || 'Unable to submit story');
      setMessageType('error');
    }
  };
  const uploadCover = async event => {
    const image = event.target.files?.[0];
    if (!image) return;
    const body = new FormData();
    body.append('image', image);
    try {
      const { data } = await api.post('/uploads', body);
      updateForm('coverImage', data.url);
      updateForm('coverImagePublicId', data.publicId);
      setMessage('Cover image uploaded');
      setMessageType('success');
    } catch (error) {
      setMessage(error.response?.data?.message || 'Image upload failed. Check Cloudinary setup.');
      setMessageType('error');
    } finally {
      event.target.value = '';
    }
  };
  const remove = async blog => {
    if (!window.confirm('Delete this story permanently?')) return;
    try { await api.delete(`/blogs/${blog._id}`); setMessage('Story deleted'); loadBlogs(); }
    catch (error) { setMessage(error.response?.data?.message || 'Unable to delete story'); setMessageType('error'); }
  };
  const toggleBlogSelection = blogId => {
    setSelectedBlogIds(current => current.includes(blogId)
      ? current.filter(selectedId => selectedId !== blogId)
      : [...current, blogId]);
  };
  const normalizedBlogSearch = blogSearchTerm.trim().toLowerCase();
  const filteredBlogs = blogs.filter(blog => {
    const matchesStatus = blogStatusFilter === 'all'
      || (blogStatusFilter === 'draft' && blog.status === 'draft')
      || (blogStatusFilter === 'pending' && blog.status !== 'draft' && blog.approvalStatus === 'pending')
      || (blogStatusFilter === 'published' && blog.status === 'published' && blog.approvalStatus === 'approved')
      || (blogStatusFilter === 'scheduled' && blog.status === 'scheduled')
      || (blogStatusFilter === 'rejected' && blog.approvalStatus === 'rejected');
    const searchableText = [blog.title, blog.description, ...(blog.tags || [])].join(' ').toLowerCase();
    return matchesStatus && searchableText.includes(normalizedBlogSearch);
  });
  const filteredBlogIds = filteredBlogs.map(blog => blog._id);
  const allFilteredSelected = filteredBlogIds.length > 0 && filteredBlogIds.every(blogId => selectedBlogIds.includes(blogId));
  const toggleAllBlogs = () => {
    setSelectedBlogIds(current => allFilteredSelected
      ? current.filter(blogId => !filteredBlogIds.includes(blogId))
      : [...new Set([...current, ...filteredBlogIds])]);
  };
  const applyBulkAction = async action => {
    if (!selectedBlogIds.length) return;
    if (action === 'delete' && !window.confirm(`Permanently delete ${selectedBlogIds.length} selected stories?`)) return;
    try {
      const { data } = await api.post('/blogs/bulk', { ids: selectedBlogIds, action });
      setMessage(data.message);
      setMessageType('success');
      setSelectedBlogIds([]);
      loadBlogs();
    } catch (error) {
      setMessage(error.response?.data?.message || 'Unable to apply bulk action');
      setMessageType('error');
    }
  };
  return (
    <main className="page-shell dashboard"><div className="page-heading"><span className="eyebrow">AUTHOR STUDIO</span><h1>Your writing desk</h1></div>
      {stats && <div className="stats-grid">{Object.entries(stats).map(([key, value]) => <div className="stat-card" key={key}><strong>{value}</strong><span>{key.replace(/([A-Z])/g, ' $1')}</span></div>)}</div>}
      {message && <div className={`notice ${messageType}`}>{message}</div>}
      <form className="editor" onSubmit={event => save(event, 'draft')}>
        <h2>{editingId ? 'Edit your story' : 'Create a new story'}</h2>
        <label className="editor-field editor-character-field"><span>Story title <small>{form.title.length}/{MAX_STORY_TITLE_LENGTH}</small></span><input value={form.title} onChange={event => updateForm('title', event.target.value)} placeholder="Story title" maxLength={MAX_STORY_TITLE_LENGTH} required /></label>
        <label className="editor-field editor-character-field"><span>Short description <small>{form.description.length}/{MAX_STORY_DESCRIPTION_LENGTH}</small></span><input value={form.description} onChange={event => updateForm('description', event.target.value)} placeholder="Short description" maxLength={MAX_STORY_DESCRIPTION_LENGTH} required /></label>
        <label className="editor-field">Blog type
          <input list="blog-type-options" value={form.category} onChange={event => updateForm('category', event.target.value)} placeholder="e.g. Technology, Travel, Food" maxLength="80" required />
          <datalist id="blog-type-options">{[...new Set(['General', ...categories.map(category => category.name)])].map(category => <option key={category} value={category} />)}</datalist>
          <small>Choose a suggestion or enter your own type.</small>
        </label>
        <input value={form.tags} onChange={event => updateForm('tags', event.target.value)} placeholder="Tags, separated by commas" />
        <label className="editor-field">Schedule publication (optional)
          <input type="datetime-local" value={form.scheduledAt} onChange={event => updateForm('scheduledAt', event.target.value)} />
          <small>Admin approval is still required. The story becomes public at this time after approval.</small>
        </label>
        <label className="upload-field">Cover image (JPG, PNG or WebP, max 5 MB)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadCover} /></label>
        {form.coverImage && <img className="cover-preview" src={form.coverImage} alt="Selected cover" />}
        <div className="editor-writing-tools">
          <textarea value={form.content} onChange={event => updateForm('content', event.target.value)} placeholder="Write in Markdown: use # for headings, **bold**, *italic*, or - for lists." required />
          <DictionaryLookup searchable />
        </div>
        <div className="editor-content-stats"><span>{wordCount} words</span><span>{readingMinutes} min estimated read</span></div>
        <small className="autosave-status" role="status">{autoSaveStatus || 'Draft auto-save starts after title, description, and content are filled.'}</small>
        <div className="editor-actions">
          <button className="button button-ghost" type="button" onClick={() => setPreview(!preview)}>{preview ? 'Hide preview' : 'Preview'}</button>
          <button className="button button-primary" type="submit" disabled={autoSaving}>Save draft</button>
          <button className="button button-primary" type="button" disabled={autoSaving} onClick={event => save(event, 'published')}>Submit for approval</button>
          {editingId && <button className="button button-ghost" type="button" onClick={resetForm}>Cancel edit</button>}
        </div>
      </form>
      {preview && <article className="article-preview"><span className="category">{form.category}</span><h2>{form.title || 'Your story title'}</h2><p>{form.description || 'Your short description will appear here.'}</p>{form.coverImage && <img src={form.coverImage} alt="" />}<Suspense fallback={<p>Loading Markdown preview...</p>}><MarkdownContent content={form.content || 'Your story preview will appear here.'} /></Suspense></article>}
      <section className="management-section">
        <h2>My stories</h2>
        {blogs.length ? <>
          <div className="author-story-filters">
            <label className="search-box author-story-search"><Search size={16} aria-hidden="true" /><input value={blogSearchTerm} onChange={event => { setBlogSearchTerm(event.target.value); setSelectedBlogIds([]); }} placeholder="Search your stories" aria-label="Search stories by title, description, or tag" /></label>
            <label className="story-status-filter">Filter stories
              <select value={blogStatusFilter} onChange={event => { setBlogStatusFilter(event.target.value); setSelectedBlogIds([]); }}>
                <option value="all">All stories</option>
                <option value="draft">Drafts</option>
                <option value="pending">Pending review</option>
                <option value="published">Published</option>
                <option value="scheduled">Scheduled</option>
                <option value="rejected">Rejected</option>
              </select>
            </label>
          </div>
          <div className="bulk-actions">
            <label><input type="checkbox" checked={allFilteredSelected} onChange={toggleAllBlogs} disabled={!filteredBlogs.length} /> Select visible</label>
            <button className="button button-ghost" disabled={!selectedBlogIds.length || autoSaving} onClick={() => applyBulkAction('submit')}>Submit selected for approval</button>
            <button className="button button-danger" disabled={!selectedBlogIds.length || autoSaving} onClick={() => applyBulkAction('delete')}>Delete selected</button>
            <span>{selectedBlogIds.length} selected</span>
          </div>
          {filteredBlogs.length ? <div className="data-table">
            <div className="table-row table-head story-row"><span>Select</span><strong>Title</strong><strong>Status</strong><strong>Actions</strong></div>
            {filteredBlogs.map(blog => <div className="table-row story-row" key={blog._id}>
              <label aria-label={`Select ${blog.title}`}><input type="checkbox" checked={selectedBlogIds.includes(blog._id)} onChange={() => toggleBlogSelection(blog._id)} /></label>
              <span>{blog.title}</span>
              <span>{blog.status} · {blog.approvalStatus}{blog.scheduledAt && blog.status === 'scheduled' && <small>Scheduled {new Date(blog.scheduledAt).toLocaleString()}</small>}{blog.publishedAt && <small>Published {new Date(blog.publishedAt).toLocaleDateString()}</small>}</span>
              <span><button className="table-button" onClick={() => edit(blog)}>Edit</button>{(blog.status === 'draft' || blog.approvalStatus === 'rejected') && <button className="table-button" onClick={() => publishExisting(blog)}>Submit for approval</button>}<button className="table-button danger" onClick={() => remove(blog)}>Delete</button></span>
            </div>)}
          </div> : <p className="empty">No stories match this status.</p>}
        </> : <p className="empty">You have not created any stories yet.</p>}
      </section>
    </main>
  );
}

function AdminDashboard() {
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [blogs, setBlogs] = useState([]);
  const [comments, setComments] = useState([]);
  const [contactMessages, setContactMessages] = useState([]);
  const [categories, setCategories] = useState([]);
  const [userSearch, setUserSearch] = useState('');
  const [usersRefresh, setUsersRefresh] = useState(0);
  const [categoryForm, setCategoryForm] = useState({ name: '', description: '' });
  const [editingCategoryId, setEditingCategoryId] = useState(null);
  const [message, setMessage] = useState('');
  const [messageType, setMessageType] = useState('success');
  const notify = useCallback((text, type = 'success') => {
    setMessage(text);
    setMessageType(type);
  }, []);
  const load = useCallback(() => {
    api.get('/admin/dashboard').then(({ data }) => setStats(data.stats)).catch(error => {
      setStats(null);
      notify(error.response?.data?.message || 'Unable to load dashboard statistics', 'error');
    });
    api.get('/admin/blogs').then(({ data }) => setBlogs(data.blogs)).catch(error => {
      setBlogs([]);
      notify(error.response?.data?.message || 'Unable to load blogs', 'error');
    });
    api.get('/admin/comments').then(({ data }) => setComments(data.comments)).catch(error => {
      setComments([]);
      notify(error.response?.data?.message || 'Unable to load comments', 'error');
    });
    api.get('/admin/contact-messages').then(({ data }) => setContactMessages(data.messages)).catch(error => {
      setContactMessages([]);
      notify(error.response?.data?.message || 'Unable to load contact messages', 'error');
    });
    api.get('/admin/categories').then(({ data }) => setCategories(data.categories)).catch(error => {
      setCategories([]);
      notify(error.response?.data?.message || 'Unable to load categories', 'error');
    });
  }, [notify]);
  useEffect(load, [load]);
  useEffect(() => {
    const timer = setTimeout(() => {
      api.get('/admin/users', { params: { search: userSearch } })
        .then(({ data }) => setUsers(data.users))
        .catch(error => {
          setUsers([]);
          notify(error.response?.data?.message || 'Unable to load users', 'error');
        });
    }, 250);
    return () => clearTimeout(timer);
  }, [userSearch, usersRefresh, notify]);
  const approve = async blog => {
    try {
      await api.put(`/admin/blogs/${blog._id}/approve`);
      notify('Blog approved');
      load();
    } catch (error) {
      notify(error.response?.data?.message || 'Unable to approve blog', 'error');
    }
  };
  const reject = async blog => {
    try {
      await api.put(`/admin/blogs/${blog._id}/reject`);
      notify('Blog rejected');
      load();
    } catch (error) {
      notify(error.response?.data?.message || 'Unable to reject blog', 'error');
    }
  };
  const toggleFeatured = async blog => {
    try {
      await api.put(`/admin/blogs/${blog._id}/feature`, { isFeatured: !blog.isFeatured });
      notify(blog.isFeatured ? 'Blog removed from featured stories' : 'Blog featured');
      load();
    } catch (error) {
      notify(error.response?.data?.message || 'Unable to update featured story', 'error');
    }
  };
  const toggleUser = async user => {
    const accountStatus = user.accountStatus === 'active' ? 'blocked' : 'active';
    try {
      await api.put(`/admin/users/${user._id}/status`, { accountStatus });
      notify(`User ${accountStatus}`);
      setUsersRefresh(refresh => refresh + 1);
      load();
    } catch (error) {
      notify(error.response?.data?.message || 'Unable to update user status', 'error');
    }
  };
  const toggleRole = async user => {
    const role = user.role === 'author' ? 'reader' : 'author';
    try {
      await api.put(`/admin/users/${user._id}/role`, { role });
      notify(`${user.name} is now a ${role}`);
      setUsersRefresh(refresh => refresh + 1);
      load();
    } catch (error) {
      notify(error.response?.data?.message || 'Unable to update user role', 'error');
    }
  };
  const deleteBlog = async blog => {
    if (!window.confirm('Delete this blog?')) return;
    try {
      await api.delete(`/admin/blogs/${blog._id}`);
      notify('Blog deleted');
      load();
    } catch (error) {
      notify(error.response?.data?.message || 'Unable to delete blog', 'error');
    }
  };
  const deleteComment = async comment => {
    if (!window.confirm('Delete this comment?')) return;
    try {
      await api.delete(`/admin/comments/${comment._id}`);
      notify('Comment deleted');
      load();
    } catch (error) {
      notify(error.response?.data?.message || 'Unable to delete comment', 'error');
    }
  };
  const moderateComment = async (comment, isApproved) => {
    try {
      await api.put(`/admin/comments/${comment._id}/approval`, { status: isApproved ? 'approved' : 'rejected' });
      notify(isApproved ? 'Comment approved' : 'Comment rejected');
      load();
    } catch (error) {
      notify(error.response?.data?.message || 'Unable to moderate comment', 'error');
    }
  };
  const searchUsers = event => {
    event?.preventDefault();
    setUsersRefresh(refresh => refresh + 1);
  };
  const deleteUser = async user => {
    if (!window.confirm(`Permanently delete ${user.name} and their content? This cannot be undone.`)) return;
    try {
      await api.delete(`/admin/users/${user._id}`);
      notify('User and related content deleted');
      setUsersRefresh(refresh => refresh + 1);
      load();
    } catch (error) {
      notify(error.response?.data?.message || 'Unable to delete user', 'error');
    }
  };
  const markContactMessage = async contactMessage => {
    try {
      await api.put(`/admin/contact-messages/${contactMessage._id}/status`, { status: contactMessage.status === 'new' ? 'reviewed' : 'new' });
      notify('Contact message updated');
      load();
    } catch (error) {
      notify(error.response?.data?.message || 'Unable to update contact message', 'error');
    }
  };
  const saveCategory = async event => {
    event.preventDefault();
    try {
      if (editingCategoryId) await api.put(`/admin/categories/${editingCategoryId}`, categoryForm);
      else await api.post('/admin/categories', categoryForm);
      setCategoryForm({ name: '', description: '' });
      setEditingCategoryId(null);
      notify(editingCategoryId ? 'Category updated' : 'Category created');
      load();
    } catch (error) {
      notify(error.response?.data?.message || 'Unable to save category', 'error');
    }
  };
  const editCategory = category => {
    setEditingCategoryId(category._id);
    setCategoryForm({ name: category.name, description: category.description || '' });
  };
  const deleteCategory = async category => {
    if (!window.confirm(`Delete category "${category.name}"?`)) return;
    try {
      await api.delete(`/admin/categories/${category._id}`);
      notify('Category deleted');
      load();
    } catch (error) {
      notify(error.response?.data?.message || 'Unable to delete category', 'error');
    }
  };
  return (
    <main className="page-shell dashboard">
      <div className="page-heading"><span className="eyebrow">ADMIN</span><h1>Platform overview</h1></div>
      {message && <div className={`notice ${messageType}`}>{message}</div>}
      <div className="stats-grid">{stats ? Object.entries(stats).map(([key, value]) => <div className="stat-card" key={key}><strong>{value}</strong><span>{key.replace(/([A-Z])/g, ' $1')}</span></div>) : <p>Loading real statistics...</p>}</div>
      <section className="management-section"><h2>Manage blogs</h2><div className="data-table"><div className="table-row table-head"><strong>Title</strong><strong>Approval</strong><strong>Actions</strong></div>{blogs.map(blog => <div className="table-row" key={blog._id}><span>{blog.title}</span><span>{blog.approvalStatus}</span><span><button className="table-button" onClick={() => approve(blog)}>Approve</button><button className="table-button" onClick={() => reject(blog)}>Reject</button><button className="table-button" disabled={blog.status !== 'published' || blog.approvalStatus !== 'approved'} onClick={() => toggleFeatured(blog)}>{blog.isFeatured ? 'Unfeature' : 'Feature'}</button><button className="table-button danger" onClick={() => deleteBlog(blog)}>Delete</button></span></div>)}</div></section>
      <section className="management-section"><h2>Manage users</h2><form className="user-search" onSubmit={searchUsers}><input aria-label="Search users" value={userSearch} onChange={event => setUserSearch(event.target.value)} placeholder="Search name, username or email" /><button className="button button-ghost">Search users</button></form><div className="data-table"><div className="table-row table-head"><strong>User</strong><strong>Role</strong><strong>Status</strong><strong>Actions</strong></div>{users.map(user => <div className="table-row" key={user._id}><span>{user.name}<small>{user.email}</small></span><span>{user.role}</span><span>{user.accountStatus}</span><span>{user.role !== 'admin' && <><button className="table-button" onClick={() => toggleRole(user)}>{user.role === 'author' ? 'Make reader' : 'Make author'}</button><button className="table-button" onClick={() => toggleUser(user)}>{user.accountStatus === 'active' ? 'Block' : 'Activate'}</button><button className="table-button danger" onClick={() => deleteUser(user)}>Delete</button></>}</span></div>)}</div></section>
      <section className="management-section"><h2>Manage comments</h2><div className="data-table"><div className="table-row table-head"><strong>Comment</strong><strong>User / status</strong><strong>Actions</strong></div>{comments.map(comment => <div className="table-row" key={comment._id}><span>{comment.text}<small>{comment.blog?.title}</small></span><span>{comment.user?.name}<small>{comment.isApproved ? 'Approved' : comment.isRejected ? 'Rejected' : 'Pending approval'}</small></span><span>{!comment.isApproved && <><button className="table-button" onClick={() => moderateComment(comment, true)}>Approve</button>{!comment.isRejected && <button className="table-button" onClick={() => moderateComment(comment, false)}>Reject</button>}</>}<button className="table-button danger" onClick={() => deleteComment(comment)}>Delete</button></span></div>)}</div></section>
      <section className="management-section"><h2>Contact messages</h2>{contactMessages.length ? <div className="data-table">{contactMessages.map(contactMessage => <article className="table-row contact-row" key={contactMessage._id}><span><strong>{contactMessage.subject}</strong><small>{contactMessage.name} · <a href={`mailto:${contactMessage.email}`}>{contactMessage.email}</a></small><small>{contactMessage.message}</small></span><span>{contactMessage.status}</span><button className="table-button" onClick={() => markContactMessage(contactMessage)}>{contactMessage.status === 'new' ? 'Mark reviewed' : 'Mark new'}</button></article>)}</div> : <p className="empty">No contact messages yet.</p>}</section>
      <section className="management-section">
        <h2>Manage categories</h2>
        <form className="category-form" onSubmit={saveCategory}>
          <input value={categoryForm.name} onChange={event => setCategoryForm({ ...categoryForm, name: event.target.value })} placeholder="Category name" required />
          <input value={categoryForm.description} onChange={event => setCategoryForm({ ...categoryForm, description: event.target.value })} placeholder="Short description (optional)" />
          <button className="button button-primary">{editingCategoryId ? 'Update category' : 'Add category'}</button>
          {editingCategoryId && <button className="button button-ghost" type="button" onClick={() => { setEditingCategoryId(null); setCategoryForm({ name: '', description: '' }); }}>Cancel</button>}
        </form>
        {categories.length ? <div className="data-table">{categories.map(category => <div className="table-row category-row" key={category._id}><span><strong>{category.name}</strong><small>{category.description}</small></span><span><button className="table-button" onClick={() => editCategory(category)}>Edit</button><button className="table-button danger" onClick={() => deleteCategory(category)}>Delete</button></span></div>)}</div> : <p className="empty">No categories created yet.</p>}
      </section>
    </main>
  );
}

function About() {
  usePageMetadata({ title: 'About | The Thought Journal', description: 'Learn about The Thought Journal, a community publishing space for meaningful stories.' });
  return <main className="page-shell prose-page"><span className="eyebrow">OUR STORY</span><h1>A quieter place for bolder ideas.</h1><p>The Thought Journal is a community-driven publishing space for personal reflections, creative work, learning, and meaningful discussion.</p></main>;
}

function Terms() {
  usePageMetadata({ title: 'Terms and Conditions | The Thought Journal', description: 'Community and publishing guidelines for The Thought Journal.' });
  return <main className="page-shell prose-page"><span className="eyebrow">COMMUNITY GUIDELINES</span><h1>Terms and Conditions</h1><p>Share original work that you have the right to publish. Treat other members respectfully. Do not post unlawful, abusive, or misleading content. Authors are responsible for their submissions; administrators may remove content or accounts that violate these terms.</p><p>By creating an account, you agree to use The Thought Journal responsibly and to keep your sign-in credentials private.</p></main>;
}

function Contact() {
  usePageMetadata({ title: 'Contact | The Thought Journal', description: 'Contact The Thought Journal team with a question or message.' });
  const [form, setForm] = useState({ name: '', email: '', subject: '', message: '' });
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  const submit = async event => {
    event.preventDefault();
    setMessage('');
    setError(false);
    try {
      const { data } = await api.post('/contact', form);
      setMessage(data.message);
      setForm({ name: '', email: '', subject: '', message: '' });
    } catch (requestError) {
      setMessage(requestError.response?.data?.message || 'Unable to send your message. Please try again.');
      setError(true);
    }
  };
  return <main className="auth-shell"><section className="auth-card"><span className="eyebrow">GET IN TOUCH</span><h1>Contact us</h1><p>Send a note to The Thought Journal team.</p>{message && <div className={`notice ${error ? 'error' : 'success'}`}>{message}</div>}<form onSubmit={submit}><label>Your name<input required maxLength={80} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></label><label>Email<input required type="email" maxLength={254} value={form.email} onChange={event => setForm({ ...form, email: event.target.value })} /></label><label>Subject<input required maxLength={140} value={form.subject} onChange={event => setForm({ ...form, subject: event.target.value })} /></label><label>Message<textarea required maxLength={3000} rows="6" value={form.message} onChange={event => setForm({ ...form, message: event.target.value })} /></label><button className="button button-primary auth-submit">Send message</button></form></section></main>;
}

function Footer() {
  return <footer className="site-footer"><Logo /><nav><Link to="/explore">Explore</Link><Link to="/about">About</Link><Link to="/contact">Contact</Link><Link to="/terms">Terms</Link></nav><span>© {currentYear} The Thought Journal</span></footer>;
}

function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [messageType, setMessageType] = useState('success');
  const submit = async e => {
    e.preventDefault();
    try {
      const { data } = await api.post('/auth/forgot-password', { email });
      setMessage(data.message);
      setMessageType('success');
    } catch (error) {
      setMessage(error.response?.data?.message || 'Unable to process request');
      setMessageType('error');
    }
  };
  return <main className="auth-shell"><section className="auth-card"><h1>Reset password</h1><p>Enter your registered email address.</p>{message && <div className={`notice ${messageType}`}>{message}</div>}<form onSubmit={submit}><label>Email<input type="email" required value={email} onChange={e => setEmail(e.target.value)} /></label><button className="button button-primary auth-submit">Send reset link</button></form></section></main>;
}

function ResetPassword() {
  const token = new URLSearchParams(window.location.search).get('token');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [message, setMessage] = useState('');
  const [messageType, setMessageType] = useState('success');
  const submit = async e => {
    e.preventDefault();
    try {
      const { data } = await api.post('/auth/reset-password', { token, password, confirmPassword });
      setMessage(data.message);
      setMessageType('success');
    } catch (error) {
      setMessage(error.response?.data?.message || 'Unable to reset password');
      setMessageType('error');
    }
  };
  if (!token) {
    return <main className="auth-shell"><section className="auth-card"><h1>Reset link is missing</h1><p>Request a new password-reset link to continue.</p><Link className="button button-primary auth-submit" to="/forgot-password">Request reset link</Link></section></main>;
  }
  return <main className="auth-shell"><section className="auth-card"><h1>Choose a new password</h1>{message && <div className={`notice ${messageType}`}>{message}</div>}<form onSubmit={submit}><label>New password<input type="password" required value={password} onChange={e => setPassword(e.target.value)} /></label><label>Confirm password<input type="password" required value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} /></label><button className="button button-primary auth-submit">Reset password</button></form></section></main>;
}

function Profile({ user, setUser }) {
  const navigate = useNavigate();
  const [profile, setProfile] = useState({ name: '', username: '', bio: '', profileImage: '', profileImagePublicId: '' });
  const [message, setMessage] = useState('');
  const [messageType, setMessageType] = useState('success');
  const [securityPassword, setSecurityPassword] = useState('');
  useEffect(() => { api.get('/users/profile').then(({ data }) => setProfile({ name: data.user.name, username: data.user.username, bio: data.user.bio || '', profileImage: data.user.profileImage || '', profileImagePublicId: data.user.profileImagePublicId || '' })).catch(error => { setMessage(error.response?.data?.message || 'Unable to load profile'); setMessageType('error'); }); }, []);
  const uploadProfileImage = async event => {
    const image = event.target.files?.[0];
    if (!image) return;
    const body = new FormData();
    body.append('image', image);
    try {
      const { data } = await api.post('/uploads', body);
      setProfile(current => ({ ...current, profileImage: data.url, profileImagePublicId: data.publicId }));
      setMessage('Profile image uploaded');
      setMessageType('success');
    } catch (error) {
      setMessage(error.response?.data?.message || 'Image upload failed. Check Cloudinary setup.');
      setMessageType('error');
    } finally { event.target.value = ''; }
  };
  const submit = async e => {
    e.preventDefault();
    try { const { data } = await api.put('/users/profile', profile); setUser(current => ({ ...current, ...data.user })); setMessage(data.message); setMessageType('success'); }
    catch (error) { setMessage(error.response?.data?.message || 'Unable to update profile'); setMessageType('error'); }
  };
  const logoutAll = async () => {
    try {
      await api.post('/auth/logout-all');
      setUser(null);
      navigate('/login');
    } catch (error) {
      setMessage(error.response?.data?.message || 'Unable to sign out all devices');
      setMessageType('error');
    }
  };
  const deactivateAccount = async () => {
    if (!window.confirm('Deactivate your account? You will be signed out and need an administrator to restore it.')) return;
    try {
      const { data } = await api.delete('/auth/account', { data: { password: securityPassword } });
      window.alert(data.message);
      setUser(null);
      navigate('/');
    } catch (error) {
      setMessage(error.response?.data?.message || 'Unable to deactivate account');
      setMessageType('error');
    }
  };
  return <main className="page-shell"><div className="page-heading"><span className="eyebrow">ACCOUNT</span><h1>Your profile</h1></div>{message && <div className={`notice ${messageType}`}>{message}</div>}<form className="editor" onSubmit={submit}>{profile.profileImage && <img className="profile-image-preview" src={profile.profileImage} alt="Your profile" />}<label>Profile image<input type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadProfileImage} /></label><label>Full name<input required value={profile.name} onChange={e => setProfile({ ...profile, name: e.target.value })} /></label><label>Username<input required value={profile.username} onChange={e => setProfile({ ...profile, username: e.target.value })} /></label><label>Bio<textarea value={profile.bio} onChange={e => setProfile({ ...profile, bio: e.target.value })} /></label><button className="button button-primary">Save profile</button><Link className="text-link" to="/change-password">Change password</Link></form><section className="management-section security-settings"><h2>Session and account</h2><p>Sign out sessions on other devices, or deactivate your account.</p><button className="button button-ghost" onClick={logoutAll}>Log out all devices</button>{user?.hasPassword ? <label>Confirm your password to deactivate<input type="password" autoComplete="current-password" value={securityPassword} onChange={event => setSecurityPassword(event.target.value)} /></label> : <p>Confirm the deactivation prompt to deactivate this Google account.</p>}<button className="button button-danger" disabled={Boolean(user?.hasPassword && !securityPassword)} onClick={deactivateAccount}>Deactivate account</button></section></main>;
}

function Bookmarks() {
  const [blogs, setBlogs] = useState([]);
  const [error, setError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [sortOrder, setSortOrder] = useState('newest');
  useEffect(() => {
    api.get('/bookmarks')
      .then(({ data }) => setBlogs(data.bookmarks))
      .catch(requestError => setError(requestError.response?.data?.message || 'Unable to load bookmarks'));
  }, []);
  const categories = [...new Set(blogs.map(blog => blog.category).filter(Boolean))].sort((left, right) => left.localeCompare(right));
  const normalizedSearch = searchTerm.trim().toLowerCase();
  const filteredBlogs = blogs.filter(blog => {
    const matchesCategory = categoryFilter === 'all' || blog.category === categoryFilter;
    const searchableText = [blog.title, blog.description, blog.category, ...(blog.tags || [])].join(' ').toLowerCase();
    return matchesCategory && searchableText.includes(normalizedSearch);
  });
  const sortedBlogs = [...filteredBlogs].sort((left, right) => {
    if (sortOrder === 'title') return (left.title || '').localeCompare(right.title || '');
    const leftDate = new Date(left.publishedAt || left.createdAt || 0).getTime();
    const rightDate = new Date(right.publishedAt || right.createdAt || 0).getTime();
    return sortOrder === 'oldest' ? leftDate - rightDate : rightDate - leftDate;
  });
  return (
    <main className="page-shell">
      <div className="page-heading"><span className="eyebrow">SAVED STORIES</span><h1>My bookmarks</h1></div>
      {error
        ? <div className="notice error">{error}</div>
        : blogs.length
          ? <>
            <div className="filter-bar bookmark-filters">
              <label className="search-box"><Search size={16} aria-hidden="true" /><input value={searchTerm} onChange={event => setSearchTerm(event.target.value)} placeholder="Search saved stories" aria-label="Search saved stories" /></label>
              <select value={categoryFilter} onChange={event => setCategoryFilter(event.target.value)} aria-label="Filter bookmarks by category">
                <option value="all">All categories</option>
                {categories.map(category => <option key={category} value={category}>{category}</option>)}
              </select>
              <select value={sortOrder} onChange={event => setSortOrder(event.target.value)} aria-label="Sort bookmarked stories">
                <option value="newest">Newest published</option>
                <option value="oldest">Oldest published</option>
                <option value="title">Title A-Z</option>
              </select>
            </div>
            <p className="bookmark-result-count">{filteredBlogs.length} of {blogs.length} saved stories</p>
            {filteredBlogs.length
              ? <div className="blog-grid">{sortedBlogs.map(blog => <BlogCard key={blog._id} blog={blog} />)}</div>
              : <p className="empty">No saved stories match your search and category.</p>}
          </>
          : <p className="empty">You haven't bookmarked any blogs yet.</p>}
    </main>
  );
}

function ReadingHistory() {
  const [blogs, setBlogs] = useState([]);
  const [error, setError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  useEffect(() => {
    api.get('/users/reading-history')
      .then(({ data }) => setBlogs(data.history))
      .catch(requestError => setError(requestError.response?.data?.message || 'Unable to load reading history'));
  }, []);
  const categories = [...new Set(blogs.map(blog => blog.category).filter(Boolean))].sort((left, right) => left.localeCompare(right));
  const normalizedSearch = searchTerm.trim().toLowerCase();
  const filteredBlogs = blogs.filter(blog => {
    const matchesCategory = categoryFilter === 'all' || blog.category === categoryFilter;
    const searchableText = [blog.title, blog.description, blog.category, ...(blog.tags || [])].join(' ').toLowerCase();
    return matchesCategory && searchableText.includes(normalizedSearch);
  });
  return (
    <main className="page-shell">
      <div className="page-heading"><span className="eyebrow">RECENTLY READ</span><h1>Reading history</h1></div>
      {error
        ? <div className="notice error">{error}</div>
        : blogs.length
          ? <>
            <div className="filter-bar history-filters">
              <label className="search-box"><Search size={16} aria-hidden="true" /><input value={searchTerm} onChange={event => setSearchTerm(event.target.value)} placeholder="Search reading history" aria-label="Search reading history" /></label>
              <select value={categoryFilter} onChange={event => setCategoryFilter(event.target.value)} aria-label="Filter reading history by category">
                <option value="all">All categories</option>
                {categories.map(category => <option key={category} value={category}>{category}</option>)}
              </select>
            </div>
            <p className="bookmark-result-count">{filteredBlogs.length} of {blogs.length} stories</p>
            {filteredBlogs.length
              ? <div className="blog-grid">{filteredBlogs.map(blog => <BlogCard key={blog._id} blog={blog} />)}</div>
              : <p className="empty">No reading history matches your search and category.</p>}
          </>
          : <p className="empty">No reading history yet.</p>}
    </main>
  );
}

function ChangePassword({ user, setUser }) {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [message, setMessage] = useState('');
  const [messageType, setMessageType] = useState('success');
  const submit = async e => {
    e.preventDefault();
    try {
      const { data } = await api.post('/auth/change-password', form);
      setMessage(data.message);
      setMessageType('success');
      setUser(current => current ? { ...current, hasPassword: true } : current);
    } catch (error) {
      setMessage(error.response?.data?.message || 'Unable to change password');
      setMessageType('error');
    }
  };
  return <main className="auth-shell"><section className="auth-card"><h1>{user?.hasPassword ? 'Change password' : 'Set a password'}</h1>{message && <div className={`notice ${messageType}`}>{message}</div>}<form onSubmit={submit}>{user?.hasPassword && <label>Current password<input type="password" required value={form.currentPassword} onChange={e => setForm({ ...form, currentPassword: e.target.value })} /></label>}<label>New password<input type="password" required value={form.newPassword} onChange={e => setForm({ ...form, newPassword: e.target.value })} /></label><label>Confirm new password<input type="password" required value={form.confirmPassword} onChange={e => setForm({ ...form, confirmPassword: e.target.value })} /></label><button className="button button-primary auth-submit">{user?.hasPassword ? 'Change password' : 'Set password'}</button></form></section></main>;
}

function App() {
  const [user, setUser] = useState(null);
  const [sessionError, setSessionError] = useState('');
  useEffect(() => {
    let active = true;
    api.get('/auth/me')
      .then(({ data }) => {
        if (!active) return;
        setUser(data.user);
        setSessionError('');
      })
      .catch(error => {
        if (!active) return;
        setUser(null);
        setSessionError(error.response?.data?.message || 'Unable to check your sign-in. Please check the backend connection.');
      });
    return () => { active = false; };
  }, []);
  return (
    <>
      <Navbar user={user} setUser={setUser} />
      {sessionError && <main className="page-shell"><div className="notice error" role="alert">{sessionError}</div></main>}
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/auth/google/callback" element={<GoogleAuthCallback setUser={setUser} />} />
        <Route path="/explore" element={<Explore />} />
        <Route path="/categories/:category" element={<CategoryStories />} />
        <Route path="/tags/:tag" element={<TagStories />} />
        <Route path="/blog/:id" element={<BlogDetails user={user} />} />
        <Route path="/login" element={<AuthPage mode="login" setUser={setUser} />} />
        <Route path="/register" element={<AuthPage mode="register" setUser={setUser} />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/profile" element={user ? <Profile user={user} setUser={setUser} /> : <AuthPage mode="login" setUser={setUser} />} />
        <Route path="/reader" element={user?.role === 'reader' ? <ReaderDashboard /> : <AuthPage mode="login" setUser={setUser} />} />
        <Route path="/bookmarks" element={user ? <Bookmarks /> : <AuthPage mode="login" setUser={setUser} />} />
        <Route path="/reading-history" element={user ? <ReadingHistory /> : <AuthPage mode="login" setUser={setUser} />} />
        <Route path="/change-password" element={user ? <ChangePassword user={user} setUser={setUser} /> : <AuthPage mode="login" setUser={setUser} />} />
        <Route path="/author" element={user?.role === 'author' ? <AuthorDashboard /> : <AuthPage mode="login" setUser={setUser} />} />
        <Route path="/admin" element={user?.role === 'admin' ? <AdminDashboard /> : <AuthPage mode="login" setUser={setUser} />} />
        <Route path="/about" element={<About />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/authors/:username" element={<AuthorProfile user={user} />} />
        <Route path="*" element={<main className="page-shell"><h1>404 - Page not found</h1></main>} />
      </Routes>
      <Footer />
    </>
  );
}

export default App;
