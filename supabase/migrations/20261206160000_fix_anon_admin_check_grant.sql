-- ACİL DÜZELTME (2026-12-06): 20261206120000 is_full_admin/is_super_admin çalıştırma yetkisini anon'dan aldı.
-- Bu işlevler blog_posts / categories / site ayarları vb. RLS kurallarında çağrıldığı için giriş yapmamış
-- ziyaretçinin OKUMA istekleri de "permission denied for function is_full_admin" (401) ile düştü.
-- İşlevler auth.uid() boşken zaten false döner; anon'a çalıştırma yetkisi güvenlidir (is_admin ile aynı).
grant execute on function public.is_full_admin() to anon;
grant execute on function public.is_super_admin() to anon;
