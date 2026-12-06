# Hướng dẫn dựng Supabase cho SGFinder

Supabase lo phần **đăng nhập** và **lưu dữ liệu người dùng** (sound đã lưu, mp3 tự thêm, cài đặt, bảng xếp hạng). Gói miễn phí là đủ. Làm một lần, khoảng 15 phút.

Không gửi mật khẩu database, key `service_role` / `secret` cho ai, kể cả dán vào chat. Chỉ có **Project URL** và **anon / publishable key** là được để công khai trong web.

---

## 1. Tạo project

1. Vào https://supabase.com → **Start your project** → đăng nhập bằng GitHub.
2. **New project**:
   - Name: `sgfinder`
   - Database password: bấm **Generate**, lưu vào trình quản lý mật khẩu (không cần đưa ai).
   - Region: **Southeast Asia (Singapore)**.
3. Bấm **Create new project**, đợi 1–2 phút.

## 2. Lấy địa chỉ và key công khai

1. **Project Settings → API** (hoặc **Data API / API Keys**).
2. Chép **Project URL**, dạng `https://abcdxyz.supabase.co`.
3. Chép **anon public** key (giao diện mới gọi là **Publishable key**, bắt đầu bằng `sb_publishable_`). **Không** lấy `service_role` / `secret`.
4. Trên GitHub, mở `config.js` → bấm cây bút → thêm hai dòng rồi **Commit changes**:

```js
window.SG_CONFIG = {
  giphyKey: '',
  freesoundKey: '',
  proxy: '',
  supabaseUrl: 'https://abcdxyz.supabase.co',
  supabaseKey: 'sb_publishable_xxx',   // hoặc anon key
};
```

## 3. Tạo bảng và quyền (dán một lần)

Vào **SQL Editor → New query**, dán toàn bộ đoạn dưới, bấm **Run**. Thấy `Success` là xong. Chỉ chạy một lần; chạy lại sẽ báo trùng `policy`, không sao.

```sql
-- Sound / GIF đã thả tim
create table if not exists public.favorites (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null check (kind in ('s', 'g')),
  item_id text not null,
  data jsonb,
  created_at timestamptz not null default now(),
  primary key (user_id, kind, item_id)
);

-- Cài đặt (âm lượng, kiểu xem…)
create table if not exists public.settings (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  data jsonb not null default '{}',
  updated_at timestamptz not null default now()
);

-- Mp3 tự thêm ("Của tôi"); file nằm trong Storage, bảng chỉ giữ đường dẫn
create table if not exists public.my_sounds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  path text not null,
  created_at timestamptz not null default now()
);

-- Bảng xếp hạng: đếm lượt bấm mỗi sound theo ngày (không lưu ai bấm)
create table if not exists public.plays (
  sound_id text not null,
  day date not null default current_date,
  count integer not null default 0,
  primary key (sound_id, day)
);

alter table public.favorites enable row level security;
alter table public.settings  enable row level security;
alter table public.my_sounds enable row level security;
alter table public.plays     enable row level security;

-- Mỗi người chỉ đọc / sửa được dữ liệu của chính mình
create policy "own favorites" on public.favorites for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own settings" on public.settings for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own sounds" on public.my_sounds for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Ai cũng xem được bảng xếp hạng; chỉ cộng lượt qua hàm bên dưới
create policy "read plays" on public.plays for select to anon, authenticated using (true);

create or replace function public.count_play(sid text)
returns void language sql security definer set search_path = public as $$
  insert into public.plays (sound_id, day, count) values (left(sid, 120), current_date, 1)
  on conflict (sound_id, day) do update set count = public.plays.count + 1;
$$;
grant execute on function public.count_play(text) to anon, authenticated;

-- Người dùng tự xoá tài khoản (xoá luôn mọi dữ liệu nhờ "on delete cascade")
create or replace function public.delete_me()
returns void language sql security definer set search_path = public as $$
  -- file mp3 trong Storage được web xoá trước bằng Storage API, rồi mới gọi hàm này
  delete from auth.users where id = auth.uid();
$$;
revoke all on function public.delete_me() from public, anon;
grant execute on function public.delete_me() to authenticated;

-- Kho file mp3 riêng của từng người (không công khai), mỗi file tối đa 5 MB
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('my-sounds', 'my-sounds', false, 5242880, array['audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/ogg','audio/mp4','audio/x-m4a','audio/aac','audio/webm'])
on conflict (id) do nothing;

create policy "own files read" on storage.objects for select to authenticated
  using (bucket_id = 'my-sounds' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own files write" on storage.objects for insert to authenticated
  with check (bucket_id = 'my-sounds' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'my-sounds' and (storage.foldername(name))[1] = auth.uid()::text);

-- Lịch sử bấm của từng người (để gợi ý sound, đồng bộ giữa các máy)
create table if not exists public.history (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  item_id text not null,
  n integer not null default 1,
  last_at timestamptz not null default now(),
  primary key (user_id, item_id)
);
alter table public.history enable row level security;
create policy "own history" on public.history for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function public.bump_history(sid text)
returns void language sql security invoker set search_path = public as $$
  insert into public.history (user_id, item_id, n, last_at) values (auth.uid(), left(sid, 120), 1, now())
  on conflict (user_id, item_id) do update set n = public.history.n + 1, last_at = now();
$$;
grant execute on function public.bump_history(text) to authenticated;

-- Bảng xếp hạng: sound được bấm nhiều nhất trong N ngày
create or replace function public.top_sounds(days integer default 7, lim integer default 48)
returns table (sound_id text, plays bigint) language sql stable security definer set search_path = public as $$
  select sound_id, sum(count)::bigint from public.plays
  where day >= current_date - greatest(1, least(days, 365))
  group by sound_id order by 2 desc limit least(lim, 200);
$$;
grant execute on function public.top_sounds(integer, integer) to anon, authenticated;

-- "Người thích mấy sound này cũng hay dùng…": chỉ trả về sound có từ 2 người trở lên, không lộ ai thích gì
create or replace function public.also_liked(ids text[], lim integer default 30)
returns table (item_id text, score double precision) language sql stable security definer set search_path = public as $$
  with sig as (
    select user_id, item_id from public.favorites where kind = 's'
    union
    select user_id, item_id from public.history where n >= 2
  ), seeds as (
    select distinct user_id from sig
    where item_id = any(ids) and user_id is distinct from auth.uid()
  )
  select s.item_id, count(distinct s.user_id)::double precision
  from sig s join seeds using (user_id)
  where not (s.item_id = any(ids))
  group by s.item_id having count(distinct s.user_id) >= 2
  order by 2 desc limit least(lim, 100);
$$;
grant execute on function public.also_liked(text[], integer) to anon, authenticated;
```

## 4. Địa chỉ web được phép đăng nhập

**Authentication → URL Configuration**:

- **Site URL**: `https://sgfinder.net/` (trước đây là `https://qtienn1410.github.io/sgfinder/`)
- **Redirect URLs** → **Add URL**: `https://sgfinder.net/**` và `https://qtienn1410.github.io/sgfinder/**` (thêm `http://localhost:8000/**` nếu muốn thử trên máy).

## 5. Bật đăng nhập Google

### 5a. Trên Google Cloud

1. Vào https://console.cloud.google.com → tạo project mới tên `SGFinder`.
2. **APIs & Services → OAuth consent screen** (giao diện mới: **Google Auth Platform → Branding**):
   - User type: **External**.
   - App name: `SGFinder`, email hỗ trợ: email của Tiến.
   - Authorized domains: thêm `supabase.co` và `github.io`.
   - **Audience → Publish app** (chuyển sang In production) để ai cũng đăng nhập được, không chỉ tài khoản test.
3. **Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**.
   - Authorized JavaScript origins: `https://sgfinder.net`, `https://www.sgfinder.net` và `https://qtienn1410.github.io`
   - Authorized redirect URIs: dán **Callback URL** lấy ở bước 5b (dạng `https://abcdxyz.supabase.co/auth/v1/callback`).
   - Bấm **Create**, chép **Client ID** và **Client secret**.

### 5b. Trên Supabase

1. **Authentication → Sign In / Providers → Google** → bật **Enable**.
2. Chép **Callback URL (for OAuth)** ở đây sang bước 5a.3.
3. Dán **Client ID** và **Client secret** từ Google vào → **Save**.

(Client secret chỉ dán vào Supabase, không đưa vào web hay chat.)

## 6. Xong thì báo Minto

Nhắn "xong Supabase" là được. Phần còn lại (nút đăng nhập, đồng bộ, xoá tài khoản, bảng xếp hạng, giữ project không bị tạm dừng) Claude làm tiếp trong code.

## 7. Báo sound lỗi (thêm sau)

Khách bấm **Báo sound lỗi** trên trang sound sẽ gửi thẳng vào Supabase, không cần tài khoản. Chỉ admin (email có trong bảng `admins`) mới xem được, trong **Trang quản trị → Báo lỗi** sau khi đăng nhập Google trên web.

Vào **SQL Editor → New query**, dán đoạn dưới, **sửa hai email ở cuối** thành email Google của Tiến và Minto, rồi bấm **Run**.

```sql
-- Báo sound lỗi: ai cũng gửi được (không cần tài khoản), chỉ admin đọc
create table if not exists public.admins (email text primary key);
alter table public.admins enable row level security;  -- không ai đọc qua web; chỉ sửa trong SQL Editor

create table if not exists public.reports (
  id bigint generated always as identity primary key,
  sound_id text not null check (char_length(sound_id) <= 120),
  sound_name text check (char_length(sound_name) <= 200),
  reasons text[] not null default '{}',
  note text check (char_length(note) <= 500),
  done boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.reports enable row level security;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
grant execute on function public.is_admin() to anon, authenticated;

create policy "anyone can report" on public.reports for insert to anon, authenticated
  with check (done = false and cardinality(reasons) <= 6);
create policy "admins read reports" on public.reports for select to authenticated using (public.is_admin());
create policy "admins update reports" on public.reports for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Thêm email Google của admin (sửa lại cho đúng rồi chạy)
insert into public.admins (email) values ('email-cua-tien@gmail.com'), ('email-cua-minto@gmail.com')
on conflict do nothing;
```

Muốn thêm hay bớt admin sau này: chạy `insert into public.admins values ('email@gmail.com');` hoặc `delete from public.admins where email = 'email@gmail.com';`.

### Lưu ý

- Gói miễn phí: project không ai dùng 7 ngày sẽ bị **tạm dừng**. Web sẽ có GitHub Action ghé thăm định kỳ để tránh. Nếu lỡ bị dừng: vào supabase.com → project → **Restore**.
- Project đang chạy ở Tokyo (Nhật Bản, ap-northeast-1) nên dữ liệu người dùng được lưu ở nước ngoài. Web sẽ ghi rõ điều này ở màn hình đăng nhập và cho người dùng tự xoá tài khoản.

## 8. Thêm API key cho GIF và Hiệu ứng

Hai key này miễn phí, để công khai trong `config.js` (ai mở mã nguồn web cũng thấy), nên chỉ dùng key miễn phí, không gắn thẻ thanh toán.

**GIPHY (mục GIF → GIF GIPHY / Sticker GIPHY):**

1. Vào https://developers.giphy.com → đăng nhập → **Create an App**.
2. Chọn **API** (không chọn SDK) → **Next Step**.
3. App name: `SGFinder`, mô tả: `Thư viện GIF cho người làm video` → tick đồng ý → **Create App**.
4. Chép **API Key**. Key miễn phí chỉ được 100 lượt tìm mỗi giờ cho cả web.

**KLIPY (mục GIF → GIF KLIPY / Sticker KLIPY, nên dùng thay GIPHY):**

1. Vào https://partner.klipy.com → đăng ký bằng email hoặc Google.
2. Tạo app mới tên `SGFinder`, nền tảng **Web**, link `https://sgfinder.net/`.
3. Chép **Test API key** (100 lượt mỗi phút, đủ dùng lúc đầu). Khi web đông người, bấm **Request production key** trong trang quản lý (miễn phí cho dự án nhỏ).

**Freesound (mục Hiệu ứng, không bắt buộc vì đã có Openverse):**

1. Tạo tài khoản ở https://freesound.org và xác nhận email.
2. Vào https://freesound.org/apiv2/apply → Name `SGFinder`, Description `Tìm hiệu ứng âm thanh cho người làm video`, URL `https://sgfinder.net/` → tick đồng ý → **Request new access credentials**.
3. Chép cột **Client secret/Api key** (không phải Client id).

**Điền vào web:** mở `config.js` trên GitHub → cây bút → dán vào `klipyKey: '...'`, `giphyKey: '...'`, `freesoundKey: '...'` (key nào không có thì để trống) → **Commit changes**. 1–2 phút sau mục GIF và Hiệu ứng chạy cho mọi người.

## 9. Cho nút Tải lưu thẳng mp3 về máy (Edge Function)

Sound MyInstants chưa có trong kho thì trình duyệt chặn tải thẳng, nên nút Tải đang mở link sang MyInstants. Dựng một Edge Function nhỏ trên Supabase để tải hộ (gói miễn phí đủ dùng):

1. Supabase → **Edge Functions** → **Deploy a new function** → **Via Editor**.
2. Đặt tên đúng là `file`.
3. Xoá code mẫu, dán toàn bộ nội dung file [`supabase/functions/file/index.ts`](../supabase/functions/file/index.ts) trong repo → **Deploy function**.
4. Mở function `file` → **Details** (hoặc **Settings**) → **tắt** "Verify JWT" / "Enforce JWT verification" → **Save**. Web dùng publishable key nên phải tắt mục này; function đã tự chặn, chỉ tải từ MyInstants, Freesound, Jamendo, Wikimedia, KLIPY và chỉ cho trang SGFinder gọi.

Xong là nút Tải trên web tự lưu file mp3 về máy, không phải sửa gì thêm.

## 10. Chỉ chủ web thấy số người online

Số người đang online chỉ hiện với email có trong bảng `owners` (khác bảng `admins`: admin xem báo lỗi, owner xem thêm số online). Chạy một lần trong SQL Editor:

```sql
create table if not exists public.owners (email text primary key);
alter table public.owners enable row level security;  -- không ai đọc qua web
create or replace function public.is_owner()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.owners where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
grant execute on function public.is_owner() to anon, authenticated;
insert into public.owners (email) values ('email-cua-tien@gmail.com') on conflict do nothing;
```

Thêm người: `insert into public.owners values ('email@gmail.com');` · Bỏ: `delete from public.owners where email = 'email@gmail.com';`

## 11. Trang Cộng đồng (góp ý công khai và phản hồi của admin)

Đã chạy ngày 6/12/2026. Ghi lại để biết bảng `reports` có thêm gì:

- Cột mới: `user_id` (người gửi nếu đã đăng nhập), `token` (mã bí mật lưu trong trình duyệt người gửi, để họ xem lại góp ý của mình), `reply`, `replied_at` (câu trả lời của admin), `is_public` (người gửi chọn hiện công khai), `hidden` (admin ẩn khỏi trang Cộng đồng).
- Bảng `report_votes`: lượt "Mình cũng muốn", mỗi trình duyệt một lượt cho mỗi góp ý.
- Hàm: `community_reports()` (danh sách công khai), `my_reports(tokens)` (góp ý của chính người gửi), `vote_report(rid, voter, on_)`.
- Góp ý gửi trước ngày này đều là riêng tư (không hiện công khai) và người gửi không xem lại được vì chưa có `token`.
