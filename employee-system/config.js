// Supabase 公開前端設定；publishable key 可公開，資料存取仍由 RLS 控制。
// LINE Channel ID 是公開識別碼；Channel secret 只放 Supabase Edge Function 環境變數，絕不放前端。
window.SAJO_CONFIG = {
  supabaseUrl: 'https://tjbgtwbejijdfahxfupl.supabase.co',
  supabaseAnonKey: 'sb_publishable_Xg2yXGJx7EF5astkUs98Tw_0P4KkC3w',
  lineChannelId: '2013500253',
  lineAuthFunction: 'line-auth',
  lineRedirectUri: 'https://sajo2020.github.io/sajo/employee-system/',
};
