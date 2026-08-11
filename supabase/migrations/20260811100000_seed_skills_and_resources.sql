-- Seeds a starter skills taxonomy + one real, free learning resource per
-- skill. Both tables existed but were empty -- the job ingestion pipeline
-- has no stage yet that populates job_skills from descriptions, so the
-- mobile client's Job Detail screen (Your Fit / Your Gaps) matches this
-- taxonomy against job.description text directly at read time rather than
-- depending on a pipeline stage that doesn't exist. Scoped to the skills
-- that actually show up across our ingested postings; expand as needed.
insert into public.skills (canonical_name, aliases, category) values
  ('Python', '{}', 'language'),
  ('JavaScript', '{"JS"}', 'language'),
  ('TypeScript', '{"TS"}', 'language'),
  ('Go', '{"Golang"}', 'language'),
  ('Java', '{}', 'language'),
  ('React', '{"React.js"}', 'frontend'),
  ('Node.js', '{"NodeJS", "Node"}', 'backend'),
  ('SQL', '{}', 'data'),
  ('PostgreSQL', '{"Postgres"}', 'data'),
  ('MongoDB', '{}', 'data'),
  ('Redis', '{}', 'data'),
  ('AWS', '{"Amazon Web Services"}', 'cloud'),
  ('Docker', '{}', 'devops'),
  ('Kubernetes', '{"K8s"}', 'devops'),
  ('Terraform', '{}', 'devops'),
  ('Kafka', '{"Apache Kafka"}', 'data'),
  ('Airflow', '{"Apache Airflow"}', 'data'),
  ('dbt', '{}', 'data'),
  ('Git', '{}', 'tools'),
  ('CI/CD', '{"Continuous Integration"}', 'devops'),
  ('REST APIs', '{"REST", "RESTful"}', 'backend'),
  ('GraphQL', '{}', 'backend'),
  ('CSS', '{}', 'frontend'),
  ('HTML', '{}', 'frontend'),
  ('Django', '{}', 'backend'),
  ('Flask', '{}', 'backend'),
  ('Machine Learning', '{"ML"}', 'data'),
  ('Linux', '{}', 'tools')
on conflict (canonical_name) do nothing;

insert into public.learning_resources (skill_id, title, provider, url, is_free, level, minutes)
select s.id, r.title, r.provider, r.url, true, r.level, r.minutes
from public.skills s
join (values
  ('Python', 'The Python Tutorial', 'python.org', 'https://docs.python.org/3/tutorial/', 'beginner', 240),
  ('JavaScript', 'JavaScript Guide', 'MDN', 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide', 'beginner', 240),
  ('TypeScript', 'TypeScript Handbook', 'typescriptlang.org', 'https://www.typescriptlang.org/docs/handbook/intro.html', 'beginner', 180),
  ('Go', 'A Tour of Go', 'go.dev', 'https://go.dev/tour/welcome/1', 'beginner', 180),
  ('Java', 'Learn Java', 'dev.java', 'https://dev.java/learn/', 'beginner', 240),
  ('React', 'Learn React', 'react.dev', 'https://react.dev/learn', 'beginner', 240),
  ('Node.js', 'Introduction to Node.js', 'nodejs.org', 'https://nodejs.org/en/learn/getting-started/introduction-to-nodejs', 'beginner', 120),
  ('SQL', 'Relational Database Certification', 'freeCodeCamp', 'https://www.freecodecamp.org/learn/relational-database/', 'beginner', 300),
  ('PostgreSQL', 'PostgreSQL Tutorial', 'postgresql.org', 'https://www.postgresql.org/docs/current/tutorial.html', 'beginner', 180),
  ('MongoDB', 'Getting Started with MongoDB', 'mongodb.com', 'https://www.mongodb.com/docs/manual/tutorial/getting-started/', 'beginner', 120),
  ('Redis', 'Redis Quick Start', 'redis.io', 'https://redis.io/docs/latest/develop/get-started/', 'beginner', 90),
  ('AWS', 'AWS Getting Started', 'aws.amazon.com', 'https://aws.amazon.com/getting-started/', 'beginner', 180),
  ('Docker', 'Docker Get Started', 'docker.com', 'https://docs.docker.com/get-started/', 'beginner', 120),
  ('Kubernetes', 'Kubernetes Basics', 'kubernetes.io', 'https://kubernetes.io/docs/tutorials/kubernetes-basics/', 'intermediate', 240),
  ('Terraform', 'Terraform Tutorials', 'developer.hashicorp.com', 'https://developer.hashicorp.com/terraform/tutorials', 'intermediate', 180),
  ('Kafka', 'Kafka Quickstart', 'kafka.apache.org', 'https://kafka.apache.org/documentation/#gettingStarted', 'intermediate', 120),
  ('Airflow', 'Airflow Fundamentals Tutorial', 'airflow.apache.org', 'https://airflow.apache.org/docs/apache-airflow/stable/tutorial/fundamentals.html', 'intermediate', 180),
  ('dbt', 'dbt Introduction', 'getdbt.com', 'https://docs.getdbt.com/docs/introduction', 'intermediate', 120),
  ('Git', 'Git Documentation', 'git-scm.com', 'https://git-scm.com/doc', 'beginner', 120),
  ('CI/CD', 'Learn GitHub Actions', 'GitHub Docs', 'https://docs.github.com/en/actions/learn-github-actions', 'intermediate', 120),
  ('REST APIs', 'REST Glossary & Guide', 'MDN', 'https://developer.mozilla.org/en-US/docs/Glossary/REST', 'beginner', 60),
  ('GraphQL', 'Learn GraphQL', 'graphql.org', 'https://graphql.org/learn/', 'intermediate', 120),
  ('CSS', 'CSS Documentation', 'MDN', 'https://developer.mozilla.org/en-US/docs/Web/CSS', 'beginner', 180),
  ('HTML', 'HTML Documentation', 'MDN', 'https://developer.mozilla.org/en-US/docs/Web/HTML', 'beginner', 120),
  ('Django', 'Django Tutorial', 'djangoproject.com', 'https://docs.djangoproject.com/en/stable/intro/tutorial01/', 'intermediate', 240),
  ('Flask', 'Flask Quickstart', 'flask.palletsprojects.com', 'https://flask.palletsprojects.com/en/latest/quickstart/', 'beginner', 90),
  ('Machine Learning', 'Machine Learning Crash Course', 'Google Developers', 'https://developers.google.com/machine-learning/crash-course', 'intermediate', 900),
  ('Linux', 'Linux Command Line for Beginners', 'freeCodeCamp', 'https://www.freecodecamp.org/news/command-line-for-beginners/', 'beginner', 90)
) as r(skill_name, title, provider, url, level, minutes) on r.skill_name = s.canonical_name
on conflict do nothing;
