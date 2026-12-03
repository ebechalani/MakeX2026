// Passwords that are too easy to guess: the most common passwords of 8 or more characters in the widely published
// lists, plus a few local ones. Lower case; validateNewPassword compares the lower-cased password. No password of a
// real person or account is in this list.
export const COMMON_PASSWORDS: ReadonlySet<string> = new Set([
  // digits and keyboard rows
  '12345678', '123456789', '1234567890', '0123456789', '01234567', '87654321', '987654321', '9876543210',
  '11111111', '111111111', '1111111111', '00000000', '000000000', '22222222', '33333333', '44444444',
  '55555555', '66666666', '77777777', '88888888', '99999999', '12341234', '12344321', '11223344',
  '12121212', '123123123', '123321123', '147258369', '741852963', '789456123', '159753456', '963852741',
  '123456789a', '12345678a', '1234567a', 'a12345678', 'a123456789', '123456abc', '1234abcd', '1234qwer',
  'qwertyuiop', 'qwerty123', 'qwerty12', 'qwerty1234', 'qwertyui', 'qwerty123456', 'qwertyuiop123', 'asdfghjkl',
  'asdfghjk', 'asdfasdf', 'asdf1234', 'asdfgh123', 'zxcvbnm1', 'zxcvbnm123', 'zxcvbnmasd', '1q2w3e4r',
  '1q2w3e4r5t', '1q2w3e4r5t6y', '1qaz2wsx', '1qaz2wsx3edc', 'zaq12wsx', 'zaq1zaq1', 'qazwsxedc', 'qweasdzxc',
  'q1w2e3r4', 'q1w2e3r4t5', '1qazxsw2', 'qwer1234', 'abcd1234', 'abc12345', 'abc123456', 'abcdefgh',
  'abcdefg1', 'a1b2c3d4', 'aa123456', 'aa12345678', 'aaaaaaaa', 'abcabcabc', 'passpass', 'xxxxxxxx',
  // words
  'password', 'password1', 'password12', 'password123', 'password1234', 'password!', 'password2', 'passw0rd',
  'p@ssw0rd', 'p@ssword', 'pa$$word', '1password', 'mypassword', 'newpassword', 'password01', 'pass1234',
  'pass12345', 'test1234', 'test12345', 'testtest', 'testing123', 'admin123', 'admin1234', 'administrator',
  'changeme', 'changeme1', 'default1', 'secret123', 'letmein1', 'letmein123', 'welcome1', 'welcome123',
  'welcome2026', 'welcome2027', 'iloveyou', 'iloveyou1', 'iloveyou2', 'iloveyou12', 'loveyou1', 'lovelove',
  'sunshine', 'sunshine1', 'princess', 'princess1', 'football', 'football1', 'baseball', 'baseball1',
  'basketball', 'superman', 'superman1', 'starwars', 'starwars1', 'whatever', 'whatever1', 'trustno1',
  'computer', 'computer1', 'internet', 'internet1', 'freedom1', 'monkey123', 'dragon123', 'master123',
  'shadow123', 'chocolate', 'butterfly', 'sweetheart', 'babygirl', 'babygirl1', 'blessed1', 'goodluck',
  'hello123', 'hello1234', 'helloworld', 'liverpool', 'barcelona', 'realmadrid', 'manchester', 'arsenal1',
  'chelsea1', 'juventus', 'pokemon1', 'minecraft', 'fortnite', 'playstation', 'nintendo', 'batman123',
  'spiderman', 'samsung1', 'samsung123', 'apple123', 'google123', 'facebook', 'facebook1', 'instagram',
  'whatsapp', 'linkedin', 'qwerty1!', 'summer2026', 'winter2026', 'spring2026', 'autumn2026',
  // local, the competition and the season
  'lebanon1', 'lebanon12', 'lebanon123', 'lebanon2026', 'lebanon2027', 'beirut12', 'beirut123', 'beirut1234',
  'cedars123', 'robotics', 'robotics1', 'robotics123', 'robot123', 'robot1234', 'makeblock', 'makeblock1',
  'makeblock123', 'mblock123', 'competition', 'competition1', 'school123', 'school1234', 'myschool', 'academy1',
  'academy123', 'teacher1', 'teacher123', 'student1', 'student123', 'students', 'coach123', 'team1234',
  'teamwork', 'password2026', 'password2027', 'season2026', 'season2027', 'registration', 'register1', 'robot2027',
]);
