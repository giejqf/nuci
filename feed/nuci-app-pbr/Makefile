# SPDX-License-Identifier: Apache-2.0
#
# NuCI app: policy based routing (apps/nuci-app-pbr).

include $(TOPDIR)/rules.mk

NUCI_APP_ID:=pbr
NUCI_APP_TITLE:=NuCI app: policy based routing
NUCI_APP_DEPENDS:=+pbr
# 1.2.4 moved the service data from the instance to the service.
NUCI_APP_EXTRA_DEPENDS:=pbr (>=1.2.4-r1)
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
