# The Thought Journal — Hinglish Project Guide

## 1. Project ka overview

The Thought Journal ek full-stack blog platform hai. React browser interface render karta hai, Express REST API requests handle karta hai, aur Mongoose MongoDB mein records save/read karta hai.

```text
Browser (React) -> Axios `/api` request -> Vite dev proxy -> Express route + middleware -> Mongoose -> MongoDB
Browser (React) <- JSON response <- Express route             <- Mongoose <- MongoDB
```

Signup ke baad email verification nahi hota; user seedha login kar sakta hai. SMTP configuration sirf password-reset email ke liye chahiye.

## 2. Important folders aur files

- `frontend/src/App.jsx` — page routes, forms, reader/author/admin screens aur API calls.
- `frontend/vite.config.js` — local `/api` requests ko backend port `5000` par proxy karta hai, taaki dev mein cookie auth same-origin rahe.
- `frontend/src/index.css` — shared responsive design.
- `frontend/src/feature-overrides.css` — Markdown, autosave, security settings aur dashboard ke related styles.
- `frontend/src/main.jsx` — React app ko `BrowserRouter` ke andar start karta hai.
- `backend/server.js` — Express app, security middleware, routes, MongoDB connection aur admin seed.
- `backend/routes/` — authentication, blogs, comments, bookmarks, users, admin, upload aur contact APIs.
- `backend/models/` — MongoDB document schemas aur validation.
- `backend/middleware/auth.js` — JWT cookie/Bearer token verify karke live user aur role check karta hai.
- `postman/The-Thought-Journal.postman_collection.json` — API requests ka importable Postman collection.

## 3. Local setup aur run

1. Node.js 20+ install hona chahiye.
2. Project root mein `npm run install:all` chalao.
3. `backend/.env.example` ko `backend/.env` copy karo. Atlas URI, random `JWT_SECRET`, admin email/password aur frontend origin configure karo. Google sign-in ke liye Google Cloud OAuth client ID/secret aur exact callback URL bhi set karo. `.env` ko kabhi GitHub par push mat karo.
4. Password reset ke liye SMTP variables; cover/profile upload ke liye Cloudinary variables configure karo.
5. Backend terminal: `npm run dev:backend`.
6. Frontend terminal: `npm run dev:frontend`. Terminal mein jo Vite URL aaye, wahi open karo. Port 5173 occupied ho to Vite 5174 use kar sakta hai.
7. Health check: `http://localhost:5000/api/health`.

Commands:

```sh
npm run build
npm run test
npm run lint --prefix frontend
```

## 4. Roles aur auth flow

- **Reader:** stories read/search karta hai, article par reading progress dekh sakta hai aur long story se top par wapas ja sakta hai; comments newest ya oldest order mein dekh sakta hai; bookmarks ko search/category se filter aur publish date/title se sort kar sakta hai; reading history ko search/category se filter kar sakta hai; login ke baad like, comment, reply aur bookmark kar sakta hai.
- **Author:** Reader features ke saath apni stories create/edit/delete karta hai, Education, Travel, Technology jaise suggested blog types select karta hai ya custom type enter karta hai, drafts save/auto-save karta hai, stories ko title/description/tag aur status se search/filter karta hai aur approval ke liye submit karta hai. Writing editor mein live word-count/estimated reading time aur side panel dictionary lookup milta hai. Optional local date/time dene par admin approval ke baad story schedule hoti hai; admin approval schedule ke baad mile to story turant public hoti hai.
- **Admin:** configured backend account se login karke users, roles, blogs, comments aur categories manage karta hai.

Registration par password bcrypt se hash hota hai. Login ke baad JWT `HttpOnly` cookie mein rakha jata hai; JavaScript `localStorage` mein token nahi rakhta. Har protected API token ke saath current MongoDB user/role bhi verify karti hai.

Navbar notification inbox mein admins ko author story review submit kare to alert milta hai; approve hone par author ko admin ke naam ke saath approval alert aur us author ko follow karne wale active readers ko story public hone par new-story alert milta hai. Rejected story par author ko rejection alert milta hai. Readers public author profile se follow/unfollow kar sakte hain aur Reader dashboard mein apni followed authors list manage kar sakte hain. Users sirf apni notifications dekh aur read-mark kar sakte hain; unread count har 30 seconds mein refresh hota hai. Profile photo upload/save karne ke baad navbar avatar update hota hai.

Published story mein English words clickable hote hain; click karne par English definition aur us definition ka Hindi translation dictionary panel mein dikhta hai. Author editor mein bhi word search panel available hai. Browser selected word ko public dictionary service aur wahan se mili definition ko public translation service bhejta hai; story ya draft content nahi bheja jata. Is feature ke liye internet connection zaroori hai, aur service unavailable ho to error user ko dikhaya jata hai.

Scheduled stories `scheduled` state mein private rehti hain. Backend startup par aur har 30 seconds mein due, admin-approved stories check karta hai; due time par story public hoti hai aur followers ko notification milti hai. Schedule input browser ke local time zone mein hai, database mein UTC date store hoti hai.

Google sign-in ke liye OAuth client configuration zaroori hai. Google se naya account Reader ya Author ban sakta hai, Admin nahi; existing email/password account ko Google se automatically link nahi kiya jata. Google-only account profile se local password set kar sakta hai.

Blog type ke built-in options mein Education, Travel, Technology, Business, Health & Wellness, Food, Finance, Entertainment, Sports, Lifestyle, Science, History, Art & Culture, Books & Literature, Parenting, Relationships, Reviews, aur custom type shamil hain. Author apna custom type bhi enter kar sakta hai; approved public story ka type Home aur Explore filter mein dikhta hai.

`sessionVersion` se “log out all devices” kaam karta hai: account version badalta hai, purane JWT reject hote hain. Password reset/change par bhi purane sessions revoke hote hain. Account deactivation status set karta hai aur sessions invalidate karta hai. Deactivated user ko admin activate kar sakta hai.

### Password reset

1. Forgot Password par registered email bhejo.
2. Backend random reset token banata hai, database mein token ka hash aur expiry rakhta hai.
3. SMTP configured ho to email mein reset URL aata hai.
4. Reset endpoint token verify karke bcrypt-hashed password save karta hai; token one-time hota hai.

SMTP missing ho to API `503` return karti hai; jhootha success nahi dikhaya jata.

## 5. Database models (high level)

- **User:** name, unique username/email, optional bcrypt password (Google-only accounts), optional Google subject ID, role, profile image, bio, accepted terms time, account status, session version, reset-token hash/expiry, timestamps.
- **Notification:** recipient, notification type/title/message, related story, read state, timestamps.
- **Follow:** reader follower aur author references, timestamps; reader/author pair unique hota hai.
- **Blog:** title, unique slug, description, Markdown content, cover image URL, author-selected category/blog type, tags, author reference, draft/published/scheduled state, approval state, scheduled and published times, views, timestamps.
- **Comment:** blog/user references, text, optional parent comment (reply), timestamps.
- **Like / Bookmark:** user aur blog references; compound unique index duplicate records rokta hai.
- **Category:** unique category name aur optional description.
- **ReadingHistory:** user/blog references aur last-read timestamps.
- **ContactMessage:** sender name/email, subject/message, new/reviewed status, timestamps.

Image files MongoDB mein nahi rakhe jate; upload Cloudinary par hota hai, aur URL MongoDB document mein save hota hai.

## 6. API quick reference

`BASE_URL` aam taur par `http://localhost:5000/api` hota hai.

| Method | Endpoint | Purpose / access |
|---|---|---|
| POST | `/auth/register` | Reader/Author signup; admin role accept nahi hota |
| POST | `/auth/login` | Role-aware login; HttpOnly cookie set karta hai |
| GET | `/auth/google` | Google OAuth shuru; new signup ke liye register mode + Terms consent |
| GET | `/auth/google/callback` | Google identity verify karke sign-in/sign-up complete |
| POST | `/auth/logout` | Current cookie clear |
| POST | `/auth/logout-all` | Protected; sab purane sessions invalidate |
| DELETE | `/auth/account` | Protected; password confirm karke account deactivate |
| GET | `/auth/me` | Current account; logged out hone par `{ user: null }` |
| GET | `/notifications` | Protected; apni recent notifications aur unread count |
| PUT | `/notifications/:id/read` | Protected; apni notification ko read-mark |
| PUT | `/notifications/read-all` | Protected; apni sab unread notifications read-mark |
| GET | `/users/author/:username` | Public author profile, published stories, follower count |
| GET | `/users/author/:username/follow-status` | Reader-only; current follow state |
| POST | `/users/author/:username/follow` | Reader-only; author follow |
| DELETE | `/users/author/:username/follow` | Reader-only; author unfollow |
| GET | `/users/following` | Reader-only; followed active authors |
| POST | `/auth/forgot-password` | Email reset link; SMTP required |
| POST | `/auth/reset-password` | Reset token se password replace |
| POST | `/auth/change-password` | Protected; current password verify |
| GET | `/blogs` | Public published/approved stories; search/category/sort/page/limit |
| GET | `/blogs/categories` | Built-in types, admin-managed categories, aur published/approved author types; Home/Explore filters |
| GET | `/blogs/:id` | Public story details; view/history update |
| GET | `/blogs/:id/related` | Similar stories |
| GET | `/blogs/:id/engagement` | Like/comment counts aur current user's state |
| GET | `/blogs/mine` | Author dashboard stories aur stats |
| POST/PUT/DELETE | `/blogs` or `/blogs/:id` | Author/Admin story lifecycle; optional ISO `scheduledAt`; future schedule requires admin approval |
| POST/DELETE | `/blogs/:id/like` | Protected like/unlike |
| GET | `/comments/:blogId` | Public story comments |
| POST | `/comments` | Protected comment/reply; body mein `blogId`, `text`, optional `parentComment` |
| PUT/DELETE | `/comments/:id` | Owner/Admin comment edit/delete |
| GET | `/bookmarks` | Protected saved stories |
| POST/DELETE | `/bookmarks/:blogId` | Protected save/remove |
| GET/PUT | `/users/profile` | Protected own profile |
| GET | `/users/reading-history` | Protected reading history |
| GET | `/users/author/:username` | Public author profile |
| POST | `/uploads` | Protected multipart upload; form key `image`; Cloudinary required |
| POST | `/contact` | Public contact message; rate-limited |
| GET | `/admin/dashboard` | Admin statistics |
| GET | `/admin/users?search=...` | Admin user list/search |
| PUT | `/admin/users/:id/role` | Admin assigns Reader/Author, never Admin |
| PUT | `/admin/users/:id/status` | Admin block/activate |
| DELETE | `/admin/users/:id` | Admin deletes non-admin and related content |
| GET | `/admin/blogs` | Admin story list |
| PUT | `/admin/blogs/:id/approve` or `/reject` | Admin moderation |
| GET | `/admin/comments` | Admin moderation list |
| GET/POST/PUT/DELETE | `/admin/categories` | Admin category management |

Protected requests Postman/browser cookie jar se authentication cookie bhejte hain. `/auth/me` anonymous state ke liye `200` aur `{ user: null }` deta hai; baaki protected routes par `401` ka matlab login required/session expired. `403` ka matlab role/permission allowed nahi; `400` invalid input; `404` resource missing; `409` duplicate; `503` external service configuration missing.

## 7. Postman kaise chalana hai

1. Postman mein `postman/The-Thought-Journal.postman_collection.json` import karo.
2. Collection variables mein API base URL, strong test password, aur `reader_email` ke liye apna accessible inbox set karo. Admin/author credentials sirf apne local Postman environment mein rakho.
3. Pehle Reader registration request bhejo, phir Reader login; Postman cookie jar ko cookie store karne do.
4. Author-only requests se pehle registered Author account se login karo.
5. Admin-only requests se pehle configured Admin se login karo.
6. Blog/comment IDs response se copy karke `blog_id` / `comment_id` variables mein paste karo.
7. Upload request mein form-data `image` ke liye valid JPG/PNG/WebP file choose karo.
8. Forgot/reset password test ke liye SMTP active hona chahiye aur email se token lena hoga.

Collection requests ko production database par bulk-run mat karo. Registration, blog creation/deletion, category creation, logout-all aur account changes persistent data/session state badalte hain. Invalid login, duplicate fields, malformed IDs, wrong roles, expired token aur invalid upload ke expected statuses ko individual requests se check karo.

## 8. Security aur limitations samajhne ke liye

- `Helmet`, CORS allowlist, auth/contact rate limits, password hashing, HttpOnly cookie aur backend role checks active hain.
- Public registration sirf Reader/Author accept karti hai.
- Story content Markdown ke roop mein render hota hai; raw HTML rendering enabled nahi hai.
- Upload par type/size aur file signature check hote hain.
- Contact message MongoDB mein save hota hai; automatic contact-email notification nahi bheji jati.
- Signup ke baad email verification nahi hota; Google sign-in Google ke verified-email claim ko check karta hai.
- Local tests focused API validation/authorization cases cover karte hain; ye complete end-to-end/production security audit nahi hain.
- GitHub publish, production MongoDB/SMTP/Cloudinary secrets, Vercel/Render deployment aur live URLs external account/owner approval ke bina claim nahi kiye ja sakte.

## 9. Viva ke liye short Q&A

**Q: React backend se kaise baat karta hai?**  
Axios `VITE_API_URL` base URL ke against HTTP request bhejta hai. Express route input validate karke Mongoose se MongoDB operation karta hai aur JSON response deta hai.

**Q: Authentication aur authorization mein farq?**  
Authentication batata hai user kaun hai; authorization check karta hai ki us role ko operation ki permission hai ya nahi.

**Q: Password plain text kyun nahi rakhte?**  
Bcrypt one-way salted hash save karta hai. Login par entered password hash se compare hota hai.

**Q: `HttpOnly` cookie kyun?**  
Browser JavaScript token read nahi kar sakta, jisse token theft ka ek common XSS route kam hota hai.

**Q: Draft aur published blog mein kya farq?**  
Draft public list mein nahi aata. Published story ko bhi approval required hai; public query sirf approved/published story return karti hai.

**Q: `parentComment` kya hai?**  
Ye original comment ka reference hota hai, jis se reply ko uske parent ke neeche dikhaya ja sakta hai.

**Q: `sessionVersion` kya karta hai?**  
JWT mein version aur database version compare hota hai. Version change hone par purane devices ke JWT invalidate ho jate hain.

**Q: Cloudinary kyun?**  
Image binary external image storage mein rehti hai, database mein sirf URL/reference save hota hai.
