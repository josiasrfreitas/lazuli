select semestre, situacao_material, count(distinct student_id) as "material.alunos"
from livros
group by 1, 2;
