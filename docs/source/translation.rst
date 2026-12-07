.. _translatable-field:

==================
Translatable Field
==================

In many applications, we need a way to store a value for multiple natural languages. Since this is a
common requirement, many solution have evolved over time for the Django ecosystem. Their common goal
is to provide a way to store a value for each language in the database. This often is done by
providing a separate input field for each language. However, this can quickly become cumbersome and
cluttered, especially when dealing with many languages.

**django-formset** does not attempt to reinvent the wheel here. Instead it focuses on a better user
experience when editing such values in form editors created with this library.


and provide a new way to store translatable values in the database. Instead, it


Implementation Details
======================
, but none of them provides a
way to
edit these values in the admin interface. One of the most popular solutions is





`django-modeltranslation`_, 

provides a way to store such values in the database using the



To name some
early implementations, there are the packages `django-hvad`_ and `django-parler`_. They both provide a way to store such values in the database using the so-called "shared model" approach. This means that there is a main model containing the fields that are not translatable, and a separate model containing the translatable fields. The two models are linked together using a foreign key.

https://github.com/zmathew/django-linguo
