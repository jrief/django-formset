from django.conf import settings
from django.db import migrations, models
from django.core.management import call_command
import django.utils.timezone
import formset.formfields
import formset.modelfields


def initialize_opinions(apps, schema_editor):
    OpinionModel = apps.get_model('testapp', 'OpinionModel')
    for counter in range(1, 3000):
        label = f"Opinion {counter:04}"
        OpinionModel.objects.create(tenant=1, label=label)
    for counter in range(1, 500):
        label = f"Übung {counter:04}"
        OpinionModel.objects.create(tenant=1, label=label)
    for counter in range(1, 500):
        label = f"Оптион {counter:04}"
        OpinionModel.objects.create(tenant=1, label=label)
    for counter in range(1, 500):
        label = f"επιλογή {counter:04}"
        OpinionModel.objects.create(tenant=1, label=label)


def initialize_counties(apps, schema_editor):
    call_command('loaddata', settings.BASE_DIR / 'testapp/fixtures/counties.json', verbosity=0)
    CountyUnnormalized = apps.get_model('testapp', 'CountyUnnormalized')
    State = apps.get_model('testapp', 'State')
    County = apps.get_model('testapp', 'County')
    for county in CountyUnnormalized.objects.all():
        state, _ = State.objects.get_or_create(code=county.state_code, name=county.state_name)
        County.objects.create(state=state, name=county.county_name)


def initialize_reporters(apps, schema_editor):
    call_command('loaddata', settings.BASE_DIR / 'testapp/fixtures/reporters.json', verbosity=0)


def initialize_pages(apps, schema_editor):
    call_command('loaddata', settings.BASE_DIR / 'testapp/fixtures/pages.json', verbosity=0)


class Migration(migrations.Migration):

    initial = True

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='Annotation',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('content', models.CharField(max_length=200)),
                ('created_by', models.CharField(db_index=True, editable=False, max_length=40)),
            ],
        ),
        migrations.CreateModel(
            name='BlogModel',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('body', formset.modelfields.RichTextField()),
                ('created_by', models.CharField(db_index=True, editable=False, max_length=40)),
            ],
        ),
        migrations.CreateModel(
            name='CountyUnnormalized',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('state_code', models.CharField(max_length=2, verbose_name='State code')),
                ('state_name', models.CharField(db_index=True, max_length=20, verbose_name='State name')),
                ('county_name', models.CharField(max_length=30, verbose_name='County name')),
            ],
            options={
                'ordering': ['state_name', 'county_name'],
            },
        ),
        migrations.CreateModel(
            name='User',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('username', models.CharField(help_text='Required. 150 characters or fewer. Letters, digits and @/./+/-/_ only.', max_length=150, verbose_name='Username')),
                ('first_name', models.CharField(blank=True, max_length=150, verbose_name='First name')),
                ('last_name', models.CharField(blank=True, max_length=150, verbose_name='Last name')),
                ('email', models.EmailField(blank=True, max_length=254, verbose_name='Email address')),
                ('is_staff', models.BooleanField(default=False, help_text='Designates whether the user can log into this admin site.', verbose_name='Staff status')),
                ('is_active', models.BooleanField(default=True, help_text='Designates whether this user should be treated as active.', verbose_name='active')),
                ('date_joined', models.DateTimeField(default=django.utils.timezone.now, verbose_name='date joined')),
                ('is_superuser', models.BooleanField(default=False, help_text='Designates that this user has all permissions without explicitly assigning them.', verbose_name='superuser status')),
                ('created_by', models.CharField(db_index=True, editable=False, max_length=40)),
            ],
        ),
        migrations.CreateModel(
            name='PollModel',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('created_by', models.CharField(db_index=True, editable=False, max_length=40)),
            ],
        ),
        migrations.CreateModel(
            name='Reporter',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('full_name', models.CharField(max_length=70)),
            ],
        ),
        migrations.CreateModel(
            name='State',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('code', models.CharField(max_length=2, verbose_name='Code')),
                ('name', models.CharField(db_index=True, max_length=20, verbose_name='Name')),
            ],
            options={
                'ordering': ['name'],
            },
        ),
        migrations.CreateModel(
            name='Company',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(help_text='The name of the company', max_length=50, verbose_name='Company name')),
                ('created_by', models.CharField(db_index=True, editable=False, max_length=40)),
            ],
            options={
                'verbose_name': 'Company',
                'verbose_name_plural': 'Companies',
                'constraints': [models.UniqueConstraint(fields=('name', 'created_by'), name='unique_company')],
            },
        ),
        migrations.CreateModel(
            name='Component',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('type', models.CharField(max_length=16)),
                ('created_by', models.CharField(editable=False, max_length=40)),
                ('context', models.JSONField(default=dict)),
            ],
            options={
                'verbose_name': 'Component',
                'verbose_name_plural': 'Components',
                'constraints': [models.UniqueConstraint(fields=['type', 'created_by'], name='unique_type')],
            },
        ),
        migrations.CreateModel(
            name='Department',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(help_text='The name of the department', max_length=50, verbose_name='Department name')),
                ('company', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='departments', to='testapp.company')),
            ],
            options={
                'verbose_name': 'Department',
                'verbose_name_plural': 'Departments',
                'constraints': [models.UniqueConstraint(fields=['name', 'company'], name='unique_department')],
            },
        ),
        migrations.CreateModel(
            name='ExtendUser',
            fields=[
                ('user', models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, primary_key=True, related_name='extend_user', serialize=False, to='testapp.user')),
                ('phone_number', models.CharField(blank=True, max_length=25, null=True, verbose_name='Phone Number')),
            ],
        ),
        migrations.CreateModel(
            name='UserExtension',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('phone_number', models.CharField(blank=True, max_length=25, null=True, verbose_name='Phone Number')),
                ('user', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='user_extensions', to='testapp.user')),
            ],
        ),
        migrations.CreateModel(
            name='Gallery',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(max_length=50, verbose_name='Gallery name')),
                ('created_by', models.CharField(db_index=True, editable=False, max_length=40)),
                ('extra_data', models.JSONField(default=dict)),
            ],
            options={
                'verbose_name': 'Gallery',
                'verbose_name_plural': 'Galleries',
                'constraints': [models.UniqueConstraint(fields=['name', 'created_by'], name='unique_name')]
            },
        ),
        migrations.CreateModel(
            name='Image',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('image', models.FileField(blank=True, upload_to='images')),
                ('caption', formset.modelfields.RichTextField(blank=True, null=True)),
                ('gallery', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='images', to='testapp.gallery')),
                ('position', models.PositiveIntegerField(default=0, editable=False)),
            ],
            options={'ordering': ['position'], 'indexes': [models.Index(fields=['position'], name='image_position_idx')]},
        ),
        migrations.CreateModel(
            name='OpinionModel',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('tenant', models.PositiveSmallIntegerField()),
                ('label', models.CharField(max_length=50, verbose_name='Opinion')),
            ],
            options={
                'constraints': [models.UniqueConstraint(fields=['tenant', 'label'], name='unique_label')],
            },
        ),
        migrations.CreateModel(
            name='PersonModel',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('full_name', models.CharField(max_length=50, verbose_name='Full Name')),
                ('avatar', models.FileField(blank=True, upload_to='images')),
                ('is_active', models.BooleanField(default=False, verbose_name='Active')),
                ('gender', models.CharField(choices=[('female', 'Female'), ('male', 'Male')], default=None, max_length=10, verbose_name='Gender')),
                ('birth_date', models.DateField(verbose_name='Birth Date')),
                ('continent', models.IntegerField(choices=[(1, 'America'), (2, 'Europe'), (3, 'Asia'), (4, 'Africa'), (5, 'Australia'), (6, 'Oceania'), (7, 'Antartica')], verbose_name='Continent')),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('created_by', models.CharField(db_index=True, editable=False, max_length=40)),
                ('weight', models.IntegerField(blank=True, null=True, validators=[django.core.validators.MinValueValidator(42, message='You are too lightweight.'), django.core.validators.MaxValueValidator(95, message='You are too obese.')], verbose_name='Weight in kg')),
                ('height', models.FloatField(blank=True, null=True, validators=[django.core.validators.MinValueValidator(1.45, message='You are too short.'), django.core.validators.MaxValueValidator(1.95, message='You are too tall.')], verbose_name='Height in meters')),
                ('annotation', models.TextField(blank=True, null=True, verbose_name='Annotation')),
                ('opinion', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='persons', to='testapp.opinionmodel', verbose_name='Opinion', blank=True, null=True)),
                ('opinions', models.ManyToManyField(related_name='person_groups', to='testapp.opinionmodel', verbose_name='Opinions', blank=True)),
                ('extra_data', models.JSONField(default=dict, blank=True)),
            ],
            options={
                'verbose_name': 'Person',
                'verbose_name_plural': 'Persons',
            },
        ),
        migrations.CreateModel(
            name='PageModel',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('title', models.CharField(max_length=100, verbose_name='Page Title')),
                ('slug', models.SlugField(null=True, unique=True, verbose_name='Page Slug')),
                ('content', formset.modelfields.richtext.RichTextField(blank=True, null=True, verbose_name='Page Content')),
                ('created_by', models.CharField(db_index=True, editable=False, max_length=40)),
                ('reporter', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='pages', to='testapp.reporter', verbose_name='Reporter')),
            ],
        ),
        migrations.CreateModel(
            name='IssueModel',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('title', models.CharField(max_length=100, verbose_name='Issue Title')),
                ('created_by', models.CharField(db_index=True, editable=False, max_length=40)),
                ('reporter', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.CASCADE, related_name='issues', to='testapp.reporter', verbose_name='Reporter')),
                ('reporters', models.ManyToManyField(blank=True, to='testapp.reporter', verbose_name='Reporters')),
            ],
        ),
        migrations.CreateModel(
            name='Article',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('pub_date', models.DateField()),
                ('headline', models.CharField(max_length=200)),
                ('content', models.TextField()),
                ('teaser', models.FileField(blank=True, upload_to='images')),
                ('created_by', models.CharField(db_index=True, editable=False, max_length=40)),
                ('reporter', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to='testapp.reporter')),
            ],
        ),
        migrations.CreateModel(
            name='County',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(max_length=30, verbose_name='Name')),
                ('state', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to='testapp.state')),
            ],
            options={
                'ordering': ['state', 'name'],
            },
        ),
        migrations.CreateModel(
            name='UserContact',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('phone_number', models.CharField(blank=True, max_length=25, null=True, validators=[django.core.validators.RegexValidator(message="Phone number have 4-25 digits and may start with '+'.", regex='^\\+?[ 0-9.\\-]{4,25}$')], verbose_name='Phone Number')),
                ('user', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='contacts', to=settings.AUTH_USER_MODEL)),
            ],
        ),
        migrations.CreateModel(
            name='WeightedOpinion',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('weight', models.BigIntegerField(db_index=True, default=0, verbose_name='Weighted Opinion')),
                ('opinion', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to='testapp.opinionmodel')),
                ('poll', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to='testapp.pollmodel')),
            ],
            options={
                'ordering': ['weight'],
            },
        ),
        migrations.AddField(
            model_name='pollmodel',
            name='weighted_opinions',
            field=formset.formfields.SortableManyToManyField(through='testapp.WeightedOpinion', to='testapp.opinionmodel', verbose_name='Weighted Opinions'),
        ),
        migrations.CreateModel(
            name='Team',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(help_text='The name of the team', max_length=50, verbose_name='Team name')),
                ('department', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='teams', to='testapp.department')),
            ],
            options={
                'verbose_name': 'Team',
                'verbose_name_plural': 'Teams',
                'constraints': [models.UniqueConstraint(fields=['name', 'department'], name='unique_team')],
            },
        ),
        migrations.CreateModel(
            name='ProductModel',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('title', models.CharField(max_length=50, verbose_name='Title')),
                ('price', models.DecimalField(decimal_places=2, max_digits=10, verbose_name='Price')),
                ('reporter', models.ForeignKey(default=None, null=True, on_delete=django.db.models.deletion.SET_DEFAULT, to='testapp.reporter')),
                ('properties', models.JSONField(default=dict)),
                ('extra_data', models.JSONField(default=dict)),
                ('supplier_name', models.CharField(blank=True, max_length=100, null=True, verbose_name='Supplier Name')),
                ('created_by', models.CharField(db_index=True, editable=False, max_length=40)),
                ('last_modified_at', models.DateTimeField(auto_now=True)),
            ],
            options={'verbose_name': 'Product', 'verbose_name_plural': 'Products'},
        ),
        migrations.CreateModel(
            name='ChurchModel',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('map', formset.modelfields.geomap.GeoMapField(blank=True, null=True, verbose_name='Map of Churches')),
                ('created_by', models.CharField(db_index=True, editable=False, max_length=40)),
            ],
        ),
        migrations.CreateModel(
            name='EventSeriesModel',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('created_by', models.CharField(db_index=True, editable=False, max_length=40)),
                ('name', models.CharField(max_length=100, verbose_name='Name of Event')),
                ('slug', models.CharField(max_length=50)),
                ('lead', formset.modelfields.richtext.RichTextField(max_length=500, verbose_name='Lead Text')),
                ('image', models.FileField(blank=True, null=True, upload_to='eventseries', verbose_name='Lead Image')),
                ('registration_deadline', models.DateField(null=True, verbose_name='Registration Deadline')),
            ],
            options={'verbose_name': 'Event-Series', 'verbose_name_plural': 'Event-Series'},
        ),
        migrations.CreateModel(
            name='FeeModel',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(max_length=100)),
                ('free', models.BooleanField(default=False, verbose_name='Free of Charge')),
                ('amount', models.DecimalField(decimal_places=2, max_digits=10, verbose_name='Amount')),
            ],
        ),
        migrations.CreateModel(
            name='EventOccurrenceModel',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('venue', models.CharField(max_length=100, verbose_name='Venue')),
                ('begin', models.DateTimeField()),
                ('until', models.DateTimeField()),
                ('event_series', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='occurrences', to='testapp.eventseriesmodel')),
            ],
            options={'verbose_name': 'Event Occurrence', 'verbose_name_plural': 'Event Occurrence', 'ordering': ['begin']},
        ),
        migrations.AddField(
            model_name='eventseriesmodel',
            name='fees',
            field=models.ManyToManyField(to='testapp.feemodel', verbose_name='Entrance Fees'),
        ),
        migrations.CreateModel(
            name='PetModel',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('species', formset.modelfields.translation.TranslatableField(verbose_name='Species')),
                ('nickname', models.CharField(max_length=50, verbose_name='Nickname')),
                ('created_by', models.CharField(db_index=True, editable=False, max_length=40)),
                ('i18n', models.JSONField()),
            ],
        ),
        migrations.CreateModel(
            name='InstructionModel',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('description', formset.modelfields.translation.TranslatableField(verbose_name='Description')),
                ('created_by', models.CharField(db_index=True, editable=False, max_length=40)),
            ],
        ),
        migrations.RunPython(initialize_opinions, reverse_code=migrations.RunPython.noop),
        migrations.RunPython(initialize_counties, reverse_code=migrations.RunPython.noop),
        migrations.RunPython(initialize_reporters, reverse_code=migrations.RunPython.noop),
        migrations.RunPython(initialize_pages, reverse_code=migrations.RunPython.noop),
    ]
